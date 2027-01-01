import { once } from 'node:events'
import { connect, createServer } from 'node:net'
import { checkScreen, expect, startApp, test } from './app.ts'

test('a public website links its terms, and has a second port', async ({ page }) => {
  const holder = createServer().listen(0, '127.0.0.1')
  await once(holder, 'listening')
  const { port } = holder.address() as { port: number }
  holder.close()
  const app = await startApp({ TERMS_URL: 'https://wikistead.example/terms', PRIVACY_URL: 'https://wikistead.example/privacy', CONTACT_URL: 'mailto:help@wikistead.example', STATUS_PORT: String(port) })
  try {
    await app.core.wikis.create(await app.actor('pia'), { name: 'Public', address: 'public', preset: 'open' })
    for (const url of [app.url, `${app.url}/-/sign-in`, app.wiki('public')]) {
      await page.goto(url)
      const footer = page.getByRole('contentinfo')
      await expect(footer.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', 'https://wikistead.example/terms')
      await expect(footer.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', 'https://wikistead.example/privacy')
      await expect(footer.getByRole('link', { name: 'Contact' })).toHaveAttribute('href', 'mailto:help@wikistead.example')
    }
    await checkScreen(page, 'links at the bottom')
    const ask = async (path: string) => (await fetch(`http://127.0.0.1:${port}${path}`)).status
    expect([await ask('/health'), await ask('/name?domain=public.wikistead.localhost'), await ask('/name?domain=private.wikistead.localhost')]).toEqual([200, 200, 404])
  } finally {
    await app.close()
  }
})

test('without these settings there are no links', async ({ app, page }) => {
  await page.goto(app.url)
  await expect(page.getByRole('contentinfo').getByRole('link')).toHaveText(['Source code'])
})

test('stopping finishes what was asked and waits for nothing else', async () => {
  const app = await startApp()
  const port = Number(new URL(app.url).port)
  // A proxy opens connections ahead of time.
  const spare = connect(port, '127.0.0.1')
  const used = connect(port, '127.0.0.1')
  await Promise.all([once(spare, 'connect'), once(used, 'connect')])
  // The server waits for the rest of this request while it is told to stop.
  used.write(`POST /-/sign-in HTTP/1.1\r\nHost: wikistead.localhost:${port}\r\nOrigin: ${app.url}\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: 21\r\n\r\nlogin=x`)
  await new Promise((resolve) => setTimeout(resolve, 500))
  const before = Date.now()
  const closed = app.close()
  setTimeout(() => used.write('&password=yyyy'), 500)
  const [answer] = await once(used, 'data')
  expect(String(answer)).toMatch(/^HTTP\/1\.1 400/)
  await closed
  expect(Date.now() - before).toBeLessThan(4000)
})

test('fonts of themes come from here and can be kept', async ({ app }) => {
  const font = await app.send(`${app.url}/-/fonts/archivo-latin-standard-normal.woff2`)
  expect(font.status).toBe(200)
  expect(font.headers).toMatchObject({ 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' })
  for (const path of ['..%2fpackage.json', 'package.json', 'constructor']) expect((await app.send(`${app.url}/-/fonts/${path}`)).status, path).toBe(404)
})
