import type { Page } from '@playwright/test'
import { EXAMPLES, isStable } from '@wikistead/theme'
import { type App, checkScreen, ensureAccount, expect, press, test } from './app.ts'

async function wiki(app: App, address: string, css: string, values = {}) {
  const ada = await app.actor('ada')
  const { id } = await app.core.wikis.create(ada, { name: 'Harrow Skerry', address, preset: 'open' })
  const theme = (await app.core.themes.list(ada, id)).themes[0]!
  if (css) await app.core.themes.publish(ada, id, theme.id, { values, css, base: theme.versionId, note: '' })
  await app.write('ada', address, 'tide', ':::box\nHigh at noon. [Back home](/)\n:::', { title: 'Tide' })
  return { ada, id, theme: theme.id, url: app.wiki(address) }
}
const color = (page: Page, selector: string) => page.locator(selector).first().evaluate((element) => getComputedStyle(element).color)
const RED = 'rgb(200, 0, 0)'
/** Writes all of the CSS anew with the keyboard. WebKit loses what `fill` puts into an empty code editor. */
async function write(page: Page, css: string): Promise<void> {
  await page.getByRole('textbox', { name: 'CSS', exact: true }).focus()
  await page.keyboard.press('ControlOrMeta+a')
  if (css) await page.keyboard.insertText(css)
  else await page.keyboard.press('Backspace')
}

test('CSS of a theme counts on pages and nowhere else', async ({ app, browser }) => {
  const { ada, id, url } = await wiki(app, 'css-pages', '.ws-area :is(h1, p) { color: rgb(200 0 0) }', { bodySize: 20 })
  const page = await browser.newPage()
  await page.goto(`${url}/tide`)
  expect(await color(page, '.ws-sheet h1')).toBe(RED)
  for (const path of ['/-/pages', '/-/search?q=tide', '/-/history/tide', '/-/changes']) {
    await page.goto(url + path)
    expect(await color(page, '#content :is(h1, p)'), path).not.toBe(RED)
  }
  // The controls still count there.
  await page.goto(`${url}/-/pages`)
  await expect(page.locator('.ws-area')).toHaveCSS('--ws-body-size', '1.25rem')

  // Following links changes the theme along the way, and nothing of it stays behind.
  const plain = await app.core.themes.add(ada, id, { from: 'standard', name: 'Plain' })
  await app.write('ada', 'css-pages', 'calm', 'Nothing here. [Tide](/tide)', { title: 'Calm', theme: plain })
  await page.goto(`${url}/calm`)
  expect(await color(page, '.ws-sheet h1')).not.toBe(RED)
  await page.getByRole('link', { name: 'Tide' }).click()
  await expect(page.getByRole('heading', { name: 'Tide' })).toBeVisible()
  await expect.poll(() => color(page, '.ws-sheet h1')).toBe(RED)
  await page.goBack()
  await expect.poll(() => color(page, '.ws-sheet h1')).not.toBe(RED)
  await page.getByRole('link', { name: 'Pages', exact: true }).first().click()
  await expect(page.getByRole('heading', { name: 'Pages' })).toBeVisible()
  expect(await color(page, '#content h1')).not.toBe(RED)
  await page.close()
})

test('CSS that hides or covers everything leaves the way out', async ({ app, person, browser }) => {
  const { url } = await wiki(app, 'css-hidden', `* { visibility: hidden !important } .ws-area { height: 900000px; position: fixed; inset: -999px; background: red; z-index: 99999 }
.ws-area { animation: spin 1s infinite !important } @keyframes spin { to { rotate: 1turn } }`)
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto(`${url}/tide`)
  await expect(page.getByText('High at noon')).toBeHidden()
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('contentinfo').getByRole('link', { name: 'Report this wiki' })).toBeAttached()
  await page.getByRole('link', { name: 'Report this page' }).click({ trial: true })
  await press(page, 'Show without its theme')
  await expect(page.getByText('High at noon')).toBeVisible()
  await checkScreen(page, 'without its theme')
  await page.getByRole('banner').getByRole('button', { name: 'Show its theme' }).click()
  await expect(page.getByText('High at noon')).toBeHidden()
  await context.close()

  // Without scripts as well.
  const plain = await person('ada', { javaScript: false })
  await plain.goto(`${url}/-/enter?to=/tide`)
  await plain.getByRole('banner').getByRole('button', { name: 'Show without its theme' }).click()
  await expect(plain.getByText('High at noon')).toBeVisible()
})

test('less motion and high contrast win over CSS', async ({ app, browser, browserName }) => {
  const { url } = await wiki(app, 'css-calm', `* { animation: spin 1s infinite !important; transition: all 9s !important } .ws-area::before { content: 'x'; animation: spin 1s infinite !important }
@keyframes spin { to { rotate: 1turn } } .ws-page p { color: rgb(200 0 0) !important; background: yellow !important }`)
  const page = await browser.newPage()
  await page.goto(`${url}/tide`)
  const running = () => page.evaluate(() => document.getAnimations().length)
  expect(await running()).toBeGreaterThan(0)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(running).toBe(0)
  // WebKit has no forced colors on any page.
  if (browserName !== 'webkit') {
    await page.emulateMedia({ forcedColors: 'active' })
    expect(await color(page, '.ws-page p')).not.toBe(RED)
  }
  await page.close()
})

test('someone sees their waiting change although CSS hides the page', async ({ app, person }) => {
  const { id, url } = await wiki(app, 'css-waiting', '.ws-area { display: none }')
  await app.sql`update wikis set approvals = 3 where id = ${id}`
  const page = await person('ben')
  await app.core.members.join(await app.actor('ben'), id)
  await app.write('ben', 'css-waiting', 'tide', 'High at one.', { title: 'Tides' })
  await page.goto(`${url}/-/enter?to=/tide`)
  await expect(page.getByText('Only you and moderators see this version.')).toBeVisible()
  await expect(page.getByText('High at one.')).toBeHidden()
  await page.getByRole('link', { name: 'See the published version' }).click()
  await page.getByRole('link', { name: 'See your waiting version' }).click()
  await page.getByRole('button', { name: 'Withdraw your version' }).click()
  await expect(page.getByText('Only you and moderators see this version.')).toHaveCount(0)
})

test('CSS is written, tried out and published without JavaScript', async ({ app, browser, person }) => {
  const { ada, id, theme, url } = await wiki(app, 'css-plain', '')
  const page = await person('ada', { javaScript: false })
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`)
  const field = page.getByRole('textbox', { name: 'CSS', exact: true })
  // Blank lines at the start count, or the numbers of lines would be wrong.
  await field.fill('\n\nh1 { color: rgb(200 0 0) }\n* { letter-spacing: 1px }\n.ws-page { background: url(gone.png) }')
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Your draft is saved.')).toBeVisible()
  await expect(field).toHaveValue(/^\n\nh1/)
  await expect(page.getByText('There is no image with the name “gone.png” any more.')).toBeVisible()
  expect(await color(page, '.ws-sheet h1')).toBe(RED)
  // Nothing of it reaches the editor around the page, or a reader.
  expect(await color(page, 'h1')).not.toBe(RED)
  expect(await field.evaluate((element) => getComputedStyle(element).letterSpacing)).toBe('normal')
  const reader = await browser.newPage()
  await reader.goto(`${url}/tide`)
  expect(await color(reader, '.ws-sheet h1')).not.toBe(RED)
  const draft = await reader.goto(`${url}/-/themes/${theme}/draft.css`)
  expect(await draft!.text()).not.toContain('200')

  // Half a rule is kept, and says where it is.
  await field.fill('h1 { color: rgb(200 0 0) }\nh2 { color: red;')
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByText('There is a mistake in the CSS, which cannot be published like this.')).toBeVisible()
  await page.getByRole('button', { name: /^Publish/ }).click()
  await expect(page.getByRole('alert')).toContainText('Line 2: This { is never closed.')
  await page.getByRole('link', { name: 'Line 2' }).click()
  await expect(page.getByText('Line 2: This { is never closed.')).toBeInViewport()
  await expect(field).toHaveValue('h1 { color: rgb(200 0 0) }\nh2 { color: red;')

  await field.fill('h1 { color: rgb(200 0 0) }')
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('heading', { name: 'What changes in the CSS' })).toBeVisible()
  await expect(page.locator('ins')).toHaveText('h1 { color: rgb(200 0 0) }')
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByText('Changed: CSS')).toBeVisible()
  await reader.goto(`${url}/tide`)
  expect(await color(reader, '.ws-sheet h1')).toBe(RED)
  await reader.close()
  await page.getByRole('link', { name: 'Version 2', exact: true }).click()
  expect(await color(page, '.ws-sheet h1')).toBe(RED)
  await page.getByText('Its CSS').click()
  await expect(page.locator('pre', { hasText: 'h1 { color' })).toBeVisible()

  // The largest CSS fits through the form.
  await page.goto(`${url}/-/themes/${theme}`)
  await field.fill(`/*${'é;{}'.repeat(19_000)}*/`)
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('Your draft is saved.')).toBeVisible()
  await field.fill(`/*${'a'.repeat(100_000)}*/`)
  await page.getByRole('button', { name: 'Save draft' }).click()
  await expect(page.getByText('This is too long. CSS can have 100 KB.')).toBeVisible()
  expect((await app.core.themes.edit(ada, id, theme)).draft!.css.length).toBe(76_004)
})

test('two admins who both changed the CSS choose one of the texts', async ({ app, person }) => {
  const { ada, id, theme, url } = await wiki(app, 'css-two', '.a { top: 0 }')
  const { versionId } = (await app.core.themes.edit(ada, id, theme)).theme
  const ben = await app.actor('ben')
  await app.sql`insert into members (wiki_id, account_id, role) values (${id}, ${ben!.accountId}, 'admin')`
  await app.core.themes.saveDraft(ada, id, theme, { values: {}, css: '.mine { top: 0 }', base: versionId, saved: 0 })
  await app.core.themes.publish(ben, id, theme, { values: {}, css: '.theirs { top: 0 }', base: versionId, note: '' })
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}/publish`)}`)
  const both = page.getByRole('group', { name: 'CSS' })
  await both.getByText('The CSS from ben').click()
  await expect(both.getByText('.theirs { top: 0 }')).toBeVisible()
  await checkScreen(page, 'a choice between two texts')
  await both.getByLabel('Yours').check()
  await page.getByRole('button', { name: 'Publish', exact: true }).click()
  await expect(page.getByRole('status')).toContainText('Version 4 is published.')
  expect((await app.core.themes.edit(ada, id, theme)).theme.css).toBe('.mine { top: 0 }')
})

test('CSS changes the page while someone writes it, and cannot lock them out', async ({ app, person }) => {
  const { ada, id, theme, url } = await wiki(app, 'css-live', '')
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`)
  await page.getByRole('tab', { name: 'CSS' }).click()
  const field = page.getByRole('textbox', { name: 'CSS', exact: true })
  await page.locator('.cm-editor').waitFor()
  await write(page, 'h1 { color: rgb(200 0 0) }')
  await expect.poll(() => color(page, '.ws-sheet h1')).toBe(RED)
  await checkScreen(page, 'the editor with CSS')
  if (process.env.PICTURES) for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 })
    await page.screenshot({ path: `${process.env.PICTURES}/css-${width}.png`, fullPage: true })
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await write(page, '* { display: none !important; position: fixed; inset: 0; z-index: 9999 }\n.a {')
  await expect(page.locator('.ws-sheet')).toBeHidden()
  await page.getByRole('button', { name: 'Publish…' }).click()
  await expect(page.getByRole('heading', { name: 'Standard', level: 1 })).toBeVisible()
  await expect(field).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toHaveText('.a {')
  await page.getByRole('tab', { name: 'Look' }).click()
  await page.getByRole('tab', { name: 'Text' }).click()
  await page.getByLabel('Size of text', { exact: true }).fill('20')
  await page.getByRole('tab', { name: 'CSS' }).click()
  await write(page, '')
  await expect(page.locator('.ws-sheet')).toBeVisible()
  await expect(page.getByText('Draft saved at')).toBeVisible()
  expect((await app.core.themes.edit(ada, id, theme)).draft).toMatchObject({ values: { bodySize: 20 }, css: '' })
})

test('mistakes and hints lead to their line, and undo stays in the CSS', async ({ app, person }) => {
  const { ada, id, theme, url } = await wiki(app, 'css-code', '')
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`)
  await page.getByRole('tab', { name: 'Text' }).click()
  await page.getByLabel('Size of text', { exact: true }).fill('20')
  await page.getByRole('tab', { name: 'CSS' }).click()
  const field = page.getByRole('textbox', { name: 'CSS', exact: true })
  await page.locator('.cm-editor').waitFor()
  await field.click()
  await page.keyboard.type('h1 { color: rgb(200 0 0) }\n')
  await expect.poll(() => color(page, '.ws-sheet h1')).toBe(RED)
  // Half a rule changes nothing that is there already.
  await page.keyboard.type('h1 { color: blue; } a { outline: none; backgroud: red; font-size: 9px } @import "x";')
  await expect(page.getByText('One mistake in the CSS')).toBeVisible()
  await page.getByRole('button', { name: 'Line 2: Themes cannot load files' }).click()
  await expect(field).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toContainText('@import')
  await expect(page.locator('.cm-lintRange-error')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Line 2: This browser does not know “backgroud”.' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Line 2: People who use the keyboard' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Line 2: Text smaller than 12 pixels' })).toBeVisible()
  await checkScreen(page, 'mistakes and hints')
  if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/css-hints.png` })
  await field.click()
  for (let step = 0; step < 30 && (await field.textContent()) !== ''; step++) await page.keyboard.press('ControlOrMeta+z')
  await expect(field).toHaveText('')
  await expect.poll(() => color(page, '.ws-sheet h1')).not.toBe(RED)
  await page.keyboard.press('Tab')
  await expect(field).not.toBeFocused()
  expect(await page.locator('.ws-page > p').first().evaluate((element) => getComputedStyle(element).fontSize)).toBe('20px')

  // Without a connection it is not saved, and it is as soon as there is one again.
  await page.context().setOffline(true)
  await write(page, 'h2 { color: rgb(200 0 0) }')
  await expect(page.getByText('Your draft is not saved.')).toBeVisible()
  await page.context().setOffline(false)
  await expect(page.getByText('Draft saved at')).toBeVisible()
  expect((await app.core.themes.edit(ada, id, theme)).draft!.css).toBe('h2 { color: rgb(200 0 0) }')
  await page.reload()
  await expect.poll(() => color(page, '.ws-sheet h2')).toBe(RED)
  await page.getByRole('tab', { name: 'CSS' }).click()
  await expect(field).toHaveText('h2 { color: rgb(200 0 0) }')
})

test('typing stays quick in a lot of CSS', async ({ app, person }) => {
  const long = Array.from({ length: 400 }, (_, index) => `.ws-page .part-${index} { color: #123456; margin: 1px }`).join('\n')
  const { theme, url } = await wiki(app, 'css-quick', long.slice(0, 20_000).replace(/\n[^\n]*$/, ''))
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}#css-3`)}`)
  await expect(page.getByRole('textbox', { name: 'CSS', exact: true })).toBeFocused()
  await page.evaluate(() => {
    const seen: number[] = []
    Object.assign(window, { seen })
    new PerformanceObserver((list) => seen.push(...list.getEntries().map(({ duration }) => duration))).observe({ type: 'longtask' })
  })
  for (let step = 0; step < 50; step++) await page.keyboard.type(step % 10 === 9 ? '\n' : 'a', { delay: step % 10 === 5 ? 350 : 20 })
  const held = await page.evaluate(() => (window as unknown as { seen: number[] }).seen)
  console.log('LOG held up for', held)
  // Four tests run at the same time here, so this only catches what is far too slow.
  expect(Math.max(0, ...held)).toBeLessThan(200)
})

test('controls say which line of the CSS changes them', async ({ app, person }) => {
  const { theme, url } = await wiki(app, 'css-over', '.ws-header { background: navy }\n.ws-page a { --ws-link: red }\n.ws-only-there { top: 0 }\n.ws-sheet .ws-box { background: none; border-color: red }')
  const edit = `${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`
  const plain = await person('ada', { javaScript: false })
  await plain.goto(edit)
  // Without scripts nobody knows what is on the page, so only custom properties count.
  await expect(plain.getByText('Your CSS changes this')).toHaveCount(1)
  await expect(plain.locator('[data-setting=link]').getByText('Your CSS changes this in line 2.')).toBeVisible()

  const page = await person('ada')
  await page.goto(edit)
  const marked = () => page.locator('.control:has(> .help)').evaluateAll((controls) => controls.map((control) => (control as HTMLElement).dataset.setting))
  await expect.poll(marked).toEqual(['link', 'headerPaper', 'tint', 'boxFill', 'boxLine'])
  await page.getByRole('tab', { name: 'Header' }).click()
  await page.locator('[data-setting=headerPaper]').getByRole('link', { name: 'line 1' }).click()
  await expect(page.getByRole('textbox', { name: 'CSS', exact: true })).toBeFocused()
  await expect(page.locator('.cm-activeLine')).toContainText('navy')
  await page.getByRole('tab', { name: 'Look' }).click()
  await checkScreen(page, 'a control that CSS changes')
  // There is no box on a list.
  await page.getByLabel('Page to show').selectOption('A list')
  await expect.poll(marked).toEqual(['link', 'headerPaper'])
  await page.getByLabel('Page to show').selectOption('All elements')
  await expect.poll(marked).toContain('boxFill')
})

for (const javaScript of [true, false]) {
  test(`an operator switches the CSS of a wiki off and on ${javaScript ? 'with' : 'without'} JavaScript`, async ({ app, person, page: visitor }) => {
    const address = javaScript ? 'css-off' : 'css-off-plain'
    const chief = javaScript ? 'cleo' : 'cyrus'
    const { theme, url } = await wiki(app, address, '.ws-page h1, .ws-sheet h1 { color: rgb(200 0 0) }', { ink: '#112233', headingInk: '#112233' })
    const title = () => visitor.locator('.ws-sheet h1').first().evaluate((heading) => getComputedStyle(heading).color)
    await visitor.goto(`${url}/tide`)
    expect(await title()).toBe('rgb(200, 0, 0)')
    const full = /id="theme-css"[^>]* href="([^"]+)"/.exec((await app.send(`${url}/tide`)).body)![1]!

    await ensureAccount(app, chief)
    await app.operator(chief)
    const page = await person(chief, { javaScript })
    await page.goto(`${app.url}/-/operator/wikis?address=${address}`)
    await page.getByLabel('Reason for switching off CSS').fill('Looks like another website')
    await page.getByRole('button', { name: 'Switch off CSS' }).click()
    await expect(page.getByText('Reason: Looks like another website')).toBeVisible()
    if (javaScript) await checkScreen(page, 'operator-css-off')

    // This browser still has the whole sheet, which it may keep for a year.
    await visitor.goto(`${url}/tide`)
    expect(await title()).toBe('rgb(17, 34, 51)')
    const answer = await app.send(url + full)
    expect([answer.status, answer.headers['cache-control']]).toEqual([200, 'private, no-cache'])
    expect(answer.body).not.toContain('200 0 0')

    const admin = await person('ada', { javaScript })
    await admin.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`)
    await expect(admin.getByText('Reason: Looks like another website')).toBeVisible()
    if (javaScript) await checkScreen(admin, 'theme-css-off')
    await admin.goto(`${url}/-/themes`)
    await expect(admin.getByText('Reason: Looks like another website')).toBeVisible()
    await admin.goto(`${url}/-/log`)
    await expect(admin.getByText('switched off the CSS of the themes: Looks like another website')).toBeVisible()

    await page.getByRole('button', { name: 'Switch the CSS on again' }).click()
    await expect(page.getByRole('button', { name: 'Switch off CSS' })).toBeVisible()
    await visitor.goto(`${url}/tide`)
    expect(await title()).toBe('rgb(200, 0, 0)')
  })
}

test('names and examples go into the CSS', async ({ app, person, page: visitor }) => {
  const { ada, id, theme, url } = await wiki(app, 'css-names', '')
  const page = await person('ada')
  await page.goto(`${url}/-/enter?to=${encodeURIComponent(`/-/themes/${theme}`)}`)
  await page.getByRole('tab', { name: 'CSS' }).click()
  await page.locator('.cm-editor').waitFor()
  await page.getByText('Names and examples', { exact: true }).click()
  await page.getByRole('button', { name: '.ws-infobox', exact: true }).click()
  await page.keyboard.type(' { color: red }')
  for (const { title } of EXAMPLES) await page.getByRole('button', { name: title }).click()
  await expect(page.locator('.cm-activeLine')).toContainText('.ws-box:not(')
  await checkScreen(page, 'theme-css-names')
  const css = `.ws-infobox { color: red }\n\n${EXAMPLES.map(({ css }) => css).join('\n\n')}\n`
  await expect.poll(async () => (await app.core.themes.edit(ada, id, theme)).draft?.css, { timeout: 10_000 }).toBe(css)

  const { versionId } = (await app.core.themes.edit(ada, id, theme)).theme
  await app.write('ada', 'css-names', 'all', '## Head\n\n:::infobox{title="I"}\nx\n:::\n\n:::box\nx\n:::\n\n:::box{color="red"}\nx\n:::\n\n:::box{color="#123456"}\nx\n:::\n\n| a | b |\n| -: | :-: |\n| 1 | 2 |\n\n::::columns\n:::column{width="30%"}\nx\n:::\n::::')
  const look = () => visitor.evaluate(() => {
    const of = (selector: string, pseudo?: string) => getComputedStyle(document.querySelector(selector)!, pseudo)
    return [of('.ws-infobox').borderRadius, of('.ws-menu').position, of('.ws-header').alignItems, of('.ws-page h2', '::before').backgroundImage.includes('star.png'), of('.ws-box').getPropertyValue('--ws-accent'), of('.ws-box.ws-color-red').getPropertyValue('--ws-accent'), of('.ws-box:not(.ws-color-red).ws-tinted').getPropertyValue('--ws-accent')]
  })
  await visitor.setViewportSize({ width: 500, height: 700 })
  await visitor.goto(`${url}/all`)
  const before = await look()
  // Everything that a finished page has can be looked up.
  const classes = await visitor.evaluate(() => [...new Set([...document.querySelectorAll('.ws-area, .ws-area *')].flatMap((element) => [...element.classList]))].filter((name) => name.startsWith('ws-')))
  expect(classes.length).toBeGreaterThan(12)
  expect(classes.filter((name) => isStable(name) === null)).toEqual([])
  await app.core.themes.publish(ada, id, theme, { values: {}, css, base: versionId, note: '' })
  await visitor.goto(`${url}/all`)
  const after = await look()
  expect(after.slice(0, 4)).toEqual(['24px', 'sticky', 'center', true])
  for (const index of [0, 1, 2, 3, 4]) expect(after[index], String(index)).not.toBe(before[index])
  expect(after.slice(5)).toEqual(before.slice(5))
  expect(await visitor.evaluate(() => { scrollTo(0, 400); return document.querySelector('.ws-menu')!.getBoundingClientRect().top })).toBe(0)

  await page.goto(`${url}/-/themes/css`)
  await checkScreen(page, 'theme-css-help')
  await expect(page.getByRole('region', { name: 'A round info box' })).toContainText('border-radius: 24px')
})
