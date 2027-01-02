import { type ChildProcess, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { request as httpRequest, type IncomingHttpHeaders } from 'node:http'
import { type AddressInfo, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AxeBuilder } from '@axe-core/playwright'
import { type Browser, type BrowserContext, expect, type Page, test as base } from '@playwright/test'
import { type Actor, type Core, createCore, parsePageName } from '@wikistead/core'
import { coreElements, createRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { createTestDatabase, ignoreLimit } from '@wikistead/db/testing'
import { SMTPServer } from 'smtp-server'

export { expect }

export const PASSWORD = 'a quiet harbour'

export interface App {
  /** Address of the main domain, without a slash at the end. */
  url: string
  wiki(address: string): string
  mails: { to: string; text: string }[]
  /** Waits for a mail to an address and returns the link in it. */
  link(to: string): Promise<string>
  /** Sends a request exactly as given, without following redirects. */
  send(url: string, options?: { method?: string; headers?: Record<string, string>; body?: string }): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }>
  operator(username: string): Promise<void>
  /** Everything the server can do, for preparing what a test needs. */
  core: Core
  actor(username: string): Promise<Actor>
  /** Creates a page or changes one, as someone. */
  write(username: string, wiki: string, path: string, markup: string, more?: { title?: string; tags?: string[]; theme?: string | null; summary?: string }): Promise<string>
  sql: Awaited<ReturnType<typeof createTestDatabase>>['db']['$client']
  close(): Promise<void>
}

/** Starts the built server with its own database and mailbox. */
export async function startApp(env: Record<string, string> = {}): Promise<App> {
  const database = await createTestDatabase()
  // Most tests are about something else, so work by newcomers does not wait there.
  await database.db.execute('alter table wikis alter column approvals set default 0')
  await ignoreLimit(database.db, 'new-wikis:')
  const mails: App['mails'] = []
  const smtp = new SMTPServer({
    authOptional: true, disabledCommands: ['STARTTLS', 'AUTH'],
    onData(stream, session, done) {
      const chunks: Buffer[] = []
      stream.on('data', (chunk: Buffer) => chunks.push(chunk))
      stream.on('end', () => {
        const body = Buffer.concat(chunks).toString().split('\r\n\r\n').slice(1).join('\n\n')
        const text = body.replaceAll('=\r\n', '').replace(/=([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
        for (const { address } of session.envelope.rcptTo) mails.push({ to: address, text })
        done()
      })
    },
  })
  smtp.listen(0, '127.0.0.1')
  await once(smtp.server, 'listening')

  const files = await mkdtemp(join(tmpdir(), 'wikistead-files-'))
  const port = await freePort()
  const url = `http://wikistead.localhost:${port}`
  const environment = {
    ...process.env, NODE_ENV: 'production', PORT: String(port), HOST: '127.0.0.1', BASE_URL: url, DATABASE_URL: database.url,
    SMTP_URL: `smtp://127.0.0.1:${(smtp.server.address() as AddressInfo).port}`, MAIL_FROM: 'WikiStead <wiki@wikistead.localhost>',
    FILES_DIR: files, SINGLE_WIKI: 'false', WIKI_LIMIT: '100', APPROVE_WIKIS: 'false', ...env,
  }
  const server = spawn('node', ['server.js'], { cwd: join(import.meta.dirname, '..'), env: environment, stdio: ['ignore', 'pipe', 'inherit'] })
  await started(server)

  const core = createCore({
    db: database.db, mailer: { send: async () => {} }, baseUrl: new URL(url), singleWiki: env.SINGLE_WIKI === 'true', wikiLimit: 100, approveWikis: false,
    files: { kind: 'disk', folder: files }, uploadLimit: 10_000_000, wikiStorage: 1_000_000_000,
  })
  const app: App = {
    core,
    async actor(username) {
      await ensureAccount(app, username)
      const [row] = await database.db.$client`select id, is_operator from accounts where username = ${username}`
      return { accountId: row!.id, username, verified: true, operator: row!.is_operator }
    },
    async write(username, wiki, path, markup, { title = path, tags = [], theme, summary = '' } = {}) {
      const actor = await app.actor(username)
      const { id: wikiId } = (await core.wikis.find(wiki))!
      const result = parseMarkup(markup, createRegistry(coreElements, { elements: await core.elements.all(wikiId), kept: [] }))
      if (!result.ok) throw new Error(result.problems[0]!.message)
      const found = await core.pages.find(actor, wikiId, parsePageName(path)!)
      const input = { title, tags, theme: theme ?? (found.kind === 'page' ? found.page.theme : null), document: result.document, summary }
      if (found.kind !== 'page') return (await core.pages.create(actor, wikiId, parsePageName(path)!, input)).id
      await core.pages.save(actor, found.page.id, { ...input, base: found.page.revision, own: found.page.waiting.find(({ kind }) => kind === 'edit') })
      return found.page.id
    },
    url,
    wiki: (address) => `http://${address}.wikistead.localhost:${port}`,
    mails,
    sql: database.db.$client,
    async link(to) {
      await expect.poll(() => mails.some((mail) => mail.to === to), { message: `mail to ${to}` }).toBe(true)
      const mail = mails.splice(mails.findLastIndex((mail) => mail.to === to), 1)[0]!
      return /https?:\/\/\S+/.exec(mail.text)![0]
    },
    send(target, { method = 'GET', headers = {}, body } = {}) {
      const { host, pathname, search } = new URL(target)
      return new Promise((resolve, reject) => {
        const request = httpRequest({ host: '127.0.0.1', port, path: pathname + search, method, headers: { host, ...headers } }, (response) => {
          let text = ''
          response.setEncoding('utf8').on('data', (chunk) => { text += chunk })
          response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body: text }))
        })
        request.on('error', reject)
        request.end(body)
      })
    },
    async operator(username) {
      await database.db.$client`update accounts set is_operator = true where username = ${username}`
    },
    async close() {
      server.kill()
      await core.close()
      await once(server, 'exit')
      smtp.close()
      await database.close()
      await rm(files, { recursive: true })
    },
  }
  return app
}

async function started(server: ChildProcess): Promise<void> {
  await Promise.race([
    new Promise<void>((resolve) => server.stdout!.on('data', (data: Buffer) => { if (/listening/i.test(data.toString())) resolve() })),
    once(server, 'exit').then(() => { throw new Error('The server did not start.') }),
  ])
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address() as AddressInfo
  server.close()
  await once(server, 'close')
  return port
}

/** One server for each test file's worker. Every test uses its own names, so they do not disturb each other. */
export const test = base.extend<{ person: (username: string, options?: { javaScript?: boolean; editor?: 'visual' | 'code' }) => Promise<Page> }, { app: App }>({
  app: [async ({}, use) => {
    const app = await startApp()
    await use(app)
    await app.close()
  }, { scope: 'worker' }],

  /**
   * Opens a separate browser in which someone is signed in. The account is created directly, to save time. The code editor
   * opens first unless a test asks for the visual one.
   */
  async person({ app, browser }, use) {
    const contexts: BrowserContext[] = []
    await use(async (username, { javaScript = true, editor = 'code' } = {}) => {
      const context = await browser.newContext({ javaScriptEnabled: javaScript })
      contexts.push(context)
      await context.addInitScript((editor) => { if (!localStorage.getItem('editor')) localStorage.setItem('editor', editor) }, editor)
      const page = await context.newPage()
      await ensureAccount(app, username)
      await signIn(page, app, username)
      return page
    })
    for (const context of contexts) await context.close()
  },
})

/** The hash of PASSWORD, made once per worker. */
let passwordHash: Promise<string> | undefined

export async function ensureAccount(app: App, username: string): Promise<void> {
  passwordHash ??= import('@node-rs/argon2').then(({ hash }) => hash(PASSWORD, { memoryCost: 19_456, timeCost: 2, parallelism: 1 }))
  await app.sql`insert into accounts (username, email, password_hash, email_verified_at)
    values (${username}, ${`${username}@example.org`}, ${await passwordHash}, now()) on conflict do nothing`
}

export async function signIn(page: Page, app: App, username: string, password = PASSWORD): Promise<void> {
  await page.goto(`${app.url}/-/sign-in`)
  await page.getByLabel('Username or email address').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('banner').getByRole('link', { name: username })).toBeVisible()
}

/** Creates a wiki through the form and leaves the page on its home. */
export async function createWiki(page: Page, app: App, address: string, { name = address, preset = 'Members' } = {}): Promise<void> {
  await page.goto(`${app.url}/-/create`)
  await page.getByLabel('Name', { exact: true }).fill(name)
  await page.getByLabel('Address', { exact: true }).fill(address)
  await page.getByRole('radio', { name: preset }).check()
  await page.getByRole('button', { name: 'Create wiki' }).click()
  await page.waitForURL(`${app.wiki(address)}/`)
}

/** Fails if a screen has known accessibility problems or scrolls sideways at 320 pixels. `except` names rules that do not fit it. */
export async function checkScreen(page: Page, name: string, except: string[] = []): Promise<void> {
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).disableRules(except).analyze()
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(' ')}`), name).toEqual([])
  const size = page.viewportSize()!
  const picture = async (width: number) => { if (process.env.PICTURES) await page.screenshot({ path: `${process.env.PICTURES}/${name}-${width}.png`, fullPage: true }) }
  await picture(size.width)
  await page.setViewportSize({ width: 320, height: 700 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), { message: `${name} at 320 pixels` }).toBeLessThanOrEqual(320)
  await picture(320)
  await page.setViewportSize(size)
}

/** Reaches a control with the Tab key alone, then uses it. Fails if nothing shows that the control has the focus. */
export async function press(page: Page, name: string, key = 'Enter'): Promise<void> {
  const look = () => page.evaluate(() => {
    let element = document.activeElement as HTMLElement | null
    // Without an address bar to go to, Firefox starts again at the text cursor, and misses what is above it.
    if (element === document.body) getSelection()?.removeAllRanges()
    const around = [element, element?.parentElement]
    while (element?.shadowRoot?.activeElement) {
      element = element.shadowRoot.activeElement as HTMLElement
      around.push(element, element.closest<HTMLElement>('.cm-editor'))
    }
    const words = (element as HTMLInputElement | null)?.labels?.[0]?.cloneNode(true) as HTMLElement | undefined
    for (const picture of words?.querySelectorAll('[aria-hidden="true"]') ?? []) picture.remove()
    // Firefox stops at parts that scroll as well, which have the text of everything in them.
    const control = element?.matches('a, button, input, select, textarea, summary, [role], [contenteditable]')
    const label = !control ? '' : element?.getAttribute('aria-label') ?? words?.textContent ?? element?.textContent
    return { label: label?.trim() ?? '', shown: around.some((element) => element && getComputedStyle(element).outlineStyle !== 'none') }
  })
  for (let step = 0; step < 80; step++) {
    await page.keyboard.press('Tab')
    if (!(await look()).label.startsWith(name)) continue
    // The code editor shows its focus a moment later.
    await expect.poll(async () => (await look()).shown, { message: `focus on "${name}"` }).toBe(true)
    return key ? page.keyboard.press(key) : undefined
  }
  throw new Error(`The Tab key does not reach "${name}".`)
}

export async function type(page: Page, label: string, text: string): Promise<void> {
  await press(page, label, '')
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type(text)
}

export type { Browser, Page }
