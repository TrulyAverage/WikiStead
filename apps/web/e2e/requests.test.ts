import { ensureAccount, expect, PASSWORD, startApp, test } from './app.ts'

test.describe('requests', () => {
  test.beforeAll(async ({ app }) => {
    await app.sql`insert into wikis (address, name, join_policy, permissions, status)
      values ('skerry', 'Harrow Skerry', 'request', ${JSON.stringify({ view: 'visitor', create: 'member', edit: 'member', rename: 'trusted', delete: 'moderator', upload: 'member', moderate: 'moderator', manage: 'admin' })}, 'active')`
  })

  test('unknown hosts get nothing', async ({ app }) => {
    for (const host of ['evil.example', 'a.b.wikistead.localhost', 'wikistead.localhost.evil.example', 'xwikistead.localhost', '127.0.0.1']) {
      const { status, body } = await app.send(app.url, { headers: { host } })
      expect([status, body], host).toEqual([404, 'Not found'])
    }
    expect((await app.send(`${app.url}/`)).status).toBe(200)
    expect((await app.send(`${app.wiki('skerry')}/-/members`)).body).toContain('Harrow Skerry')
  })

  test('an address without a wiki offers to create it', async ({ app }) => {
    for (const path of ['/', '/-/members', '/anything']) {
      const { status, body } = await app.send(app.wiki('nowhere') + path)
      expect(status, path).toBe(404)
      expect(body, path).toContain(`${app.url}/-/create?address=nowhere`)
    }
  })

  test('screens answer only where they belong', async ({ app }) => {
    for (const path of ['/-/sign-in', '/-/account', '/-/create', '/-/operator', '/-/sign-in/__data.json', '/-/authorize']) {
      expect((await app.send(app.wiki('skerry') + path)).status, path).toBe(404)
      expect((await app.send(app.wiki('skerry') + path, { method: 'POST', headers: { origin: app.wiki('skerry'), 'content-type': 'application/x-www-form-urlencoded' } })).status, path).toBe(404)
    }
    for (const path of ['/-/members', '/-/settings', '/-/session?code=x', '/-/enter']) expect((await app.send(app.url + path)).status, path).toBe(404)
  })

  test('changes need the origin of exactly the same host', async ({ app }) => {
    const post = (origin?: string, type = 'application/x-www-form-urlencoded') => app.send(`${app.url}/-/sign-in`, {
      method: 'POST', body: 'login=a&password=b', headers: { 'content-type': type, ...(origin ? { origin } : {}) },
    })
    for (const origin of [undefined, 'null', app.wiki('skerry'), 'https://evil.example', app.url.replace('http:', 'https:')]) {
      for (const type of ['application/x-www-form-urlencoded', 'application/json']) expect((await post(origin, type)).status, `${origin} ${type}`).toBe(403)
    }
    expect((await post(app.url)).status).not.toBe(403)
  })

  test('sends protective headers', async ({ app }) => {
    for (const url of [app.url, app.wiki('skerry'), `${app.wiki('nowhere')}/`, `${app.url}/-/nothing`]) {
      const { headers, body } = await app.send(url)
      const policy = String(headers['content-security-policy'])
      expect(policy).toContain("default-src 'self'")
      expect(policy).toContain("frame-ancestors 'none'")
      expect(policy).toContain("object-src 'none'")
      expect(policy).toContain(`form-action 'self' ${app.url} ${app.wiki('*')}`)
      expect(policy).not.toMatch(/unsafe-(inline|eval)/)
      expect(headers['referrer-policy']).toBe('same-origin')
      expect(headers['x-content-type-options']).toBe('nosniff')
      expect(headers['cache-control']).toMatch(/private/)
      expect(body).not.toMatch(/ style="/)
    }
  })

  test('errors show a reference and no details', async ({ app }) => {
    const { status, body } = await app.send(`${app.wiki('skerry')}/-/members?after=${encodeURIComponent('owner.x')}`)
    expect(status).toBe(200)
    expect(body).not.toContain('Failed query')
    await app.sql`alter table members rename to members_gone`
    try {
      const broken = await app.send(`${app.wiki('skerry')}/-/members`)
      expect(broken.status).toBe(500)
      expect(broken.body).toMatch(/Reference: [0-9a-f]{8}/)
      expect(broken.body).not.toMatch(/members_gone|select |relation/)
    } finally {
      await app.sql`alter table members_gone rename to members`
    }
  })
})

test('cookies are locked to one host when the installation uses https', async () => {
  const app = await startApp({ BASE_URL: 'https://wiki.example', BEHIND_PROXY: 'false' })
  try {
    await ensureAccount(app, 'zoe')
    const { status, headers } = await app.send('http://wiki.example/-/sign-in', {
      method: 'POST', body: new URLSearchParams({ login: 'zoe', password: PASSWORD }).toString(),
      headers: { accept: 'text/html', origin: 'https://wiki.example', 'content-type': 'application/x-www-form-urlencoded' },
    })
    expect(status).toBe(303)
    const cookie = headers['set-cookie']!.join()
    expect(cookie).toMatch(/^__Host-session=[\w-]{43};/)
    for (const part of ['Path=/', 'HttpOnly', 'Secure', 'SameSite=Lax']) expect(cookie).toContain(part)
    expect(cookie).not.toContain('Domain')
  } finally {
    await app.close()
  }
})

test('behind a proxy, each visitor has limits of their own', async () => {
  const app = await startApp({ BEHIND_PROXY: 'true' })
  try {
    const signIn = async (address: string) => (await app.send(`${app.url}/-/sign-in`, {
      method: 'POST', body: 'login=nobody&password=wrong',
      headers: { accept: 'text/html', origin: app.url, 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': `198.51.100.1, ${address}` },
    })).status
    for (let time = 0; time < 10; time++) expect(await signIn('203.0.113.1')).toBe(400)
    expect(await signIn('203.0.113.1')).toBe(429)
    expect(await signIn('203.0.113.2')).toBe(400)
  } finally {
    await app.close()
  }
})

test('a reference is shown even when nothing can be looked up', async ({ app }) => {
  await app.sql`alter table wikis rename to wikis_gone`
  try {
    const { status, body } = await app.send(app.wiki('skerry'))
    expect(status).toBe(500)
    expect(body).toMatch(/Reference: [0-9a-f]{8}/)
    expect(body).not.toContain('wikis_gone')
  } finally {
    await app.sql`alter table wikis_gone rename to wikis`
  }
})
