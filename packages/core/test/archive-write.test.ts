import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buffer } from 'node:stream/consumers'
import { schema } from '@wikistead/db'
import { coreRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { checkTheme, STARTERS } from '@wikistead/theme'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { writeArchive } from '../src/archive/write.ts'
import { buildFullWiki, type FullWiki, HARBOUR_CSS } from './full-wiki.ts'
import { at, content, createWorld, picture, problem, type World } from './setup.ts'
import { json, lines, readZip } from './zip.ts'

let world: World
let wiki: FullWiki
let folder: string
let path: string
let files: Map<string, Buffer>
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wikistead-archive-test-'))
  path = join(folder, 'full.zip')
  world = await createWorld()
  wiki = await buildFullWiki(world)
  await writeArchive(world.context, wiki.wikiId, path)
  files = await readZip(path)
}, 30_000)
afterAll(async () => {
  await world.close()
  await rm(folder, { recursive: true })
})

/** Who someone is in the database, in the words of an archive. */
const WHO = (id: string) => sql.raw(`(select case when a.imported_into is not null then a.imported_name when a.deleted_at is null then a.username end from accounts a where a.id = ${id})`)
const iso = (column: string) => sql.raw(`to_char(date_trunc('milliseconds', ${column}) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`)
const ADDRESS = (table: string) => sql.raw(`case when ${table}.category = '' then ${table}.name else ${table}.category || ':' || ${table}.name end`)
const sorted = (rows: object[]) => rows.map((row) => JSON.stringify(row, Object.keys(row).sort())).sort()
const nameOf = (number: number | null) => (number === null ? null : lines2people().get(number))
const lines2people = () => new Map<number, string | null>(json(files, 'people.json').map(({ person, name }: { person: number; name: string | null }) => [person, name]))

describe('an archive', () => {
  test('has the settings of the wiki', async () => {
    const settings = await world.core.wikis.settings(wiki.ana, wiki.wikiId)
    expect(json(files, 'wiki.json')).toEqual({
      format: 4, exportedAt: world.context.now().toISOString(), from: 'https://skerry.wikistead.example/', name: 'Skerry ⚓', description: 'Rocks & birds',
      settings: { lettering: settings.lettering, license: 'cc-by-4.0', joinPolicy: settings.joinPolicy, approvals: 3, permissions: settings.permissions },
      categories: { staff: { view: 'moderator' }, guide: { edit: 'trusted' } },
      categoryThemes: { guide: 3, tale: 4 }, theme: 2,
      menu: [{ label: 'Home', to: 'home' }, { label: 'More', links: [{ label: 'Tour', to: 'tour' }, { label: 'Weather', to: 'https://weather.example.org/' }] }],
    })
  })

  test('has every theme with its versions', async () => {
    const themes = lines(files, 'themes.jsonl')
    expect(themes.map(({ theme, name, adminsOnly, versions }) => [theme, name, adminsOnly, versions.map(({ number, note, by }: any) => [number, note, nameOf(by)])])).toEqual([
      [1, 'Standard', false, [[1, '', null]]], [2, 'Night 🌙', false, [[1, '', 'ana']]], [3, 'Harbour', false, [[1, '', 'ana'], [2, 'Darker', 'zed']]], [4, 'Clear', true, [[1, '', 'ana']]],
    ])
    expect(themes.map(({ versions }) => versions[0].values)).toEqual([{}, ...[STARTERS.night, STARTERS.harbour, STARTERS.clear].map(({ values }) => (checkTheme(values) as { values: object }).values)])
    expect(themes[2].versions[1].values).toEqual({ ink: '#001122', menuPlace: 'left' })
    const pages = lines(files, 'pages.jsonl')
    const own = lines(files, 'history.jsonl').filter(({ page }) => pages[page - 1].address === 'tale:crossing')
    expect(lines(files, 'theme-css.jsonl')).toEqual([{ theme: 3, version: 2, css: HARBOUR_CSS }])
    // The first one had a theme that is gone.
    expect(own.map(({ content }) => content.theme)).toEqual([null, 3])
  })

  test('has every element with its versions', () => {
    const elements = lines(files, 'elements.jsonl')
    expect(elements.map(({ element, name, formerNames, deletedAt }) => [element, name, formerNames, deletedAt !== null])).toEqual([
      [1, 'notice', [], false], [2, 'character-card', ['card', 'character'], false], [3, 'short-lived', [], true],
    ])
    const versions = lines(files, 'element-versions.jsonl')
    expect(versions.map(({ element, number, by, note, label }) => [element, number, nameOf(by), note, label])).toEqual([
      [1, 1, 'ana', '', 'Notice ⚠️'], [2, 1, 'ana', '', 'Card'], [2, 2, 'ana', 'With a notice', 'Character card'], [3, 1, null, '', 'Short-lived'],
    ])
    expect(versions[2].css).toBe('.ws-box { color: "Ä⚓" }\n')
    expect(versions[2].document.children.map(({ type }: { type: string }) => type)).toEqual(['own:notice', 'show', 'paragraph'])
    expect(versions[2].fields).toEqual(versions[1].fields)
    expect(files.get('pages/mara.md')!.toString()).toContain(':::card{name="Mara ⚓" side="Hero"}\nShe keeps the light.\n:::')
  })

  test('has every page', async () => {
    const pages = lines(files, 'pages.jsonl')
    const rows = await world.db.execute<any>(sql`select ${ADDRESS('p')} address, overrides, ${iso('p.deleted_at')} "deletedAt",
      coalesce((select jsonb_agg(${ADDRESS('r')} order by r.category, r.name) from redirects r where r.page_id = p.id), '[]') "oldAddresses" from pages p where wiki_id = ${wiki.wikiId}`)
    expect(sorted(pages.map(({ page: _, ...rest }) => rest))).toEqual(sorted([...rows]))
    expect(pages.map(({ page }) => page)).toEqual(pages.map((_, index) => index + 1))
    expect(pages.filter(({ address }) => address === 'gone')).toHaveLength(2)
    expect(pages.find(({ address }) => address === 'guide:newer-name').oldAddresses).toEqual(['old-name', 'guide:new-name'])
    expect(pages.some(({ address }) => address === 'never' || address === 'waiting')).toBe(false)
  })

  test('has every revision of them, in order', async () => {
    const pages = new Map(lines(files, 'pages.jsonl').map(({ page, address, deletedAt }) => [page, `${address} ${deletedAt}`]))
    const history = lines(files, 'history.jsonl')
    const contents = new Map<string, unknown>()
    const found = history.map(({ page, by, approvedBy, content, ...rest }) => {
      const { sameAs } = content
      if (sameAs !== undefined) {
        expect(sameAs).toBeLessThan(rest.number)
        content = contents.get(`${page} ${sameAs}`)
      }
      contents.set(`${page} ${rest.number}`, content)
      const { theme: _, ...words } = content
      return { ...rest, ...words, document: JSON.stringify(content.document), page: pages.get(page), by: nameOf(by), approvedBy: nameOf(approvedBy) }
    })
    const rows = await world.db.execute<any>(sql`select ${ADDRESS('p')} || ' ' || coalesce(${iso('p.deleted_at')}, 'null') page, r.number, r.kind, ${ADDRESS('r')} address, ${WHO('r.author_id')} by,
      ${WHO('r.approved_by')} "approvedBy", ${iso('r.created_at')} at, r.summary, r.summary_hidden_at is not null "summaryHidden", r.restored_from "restoredFrom", r.deleted,
      c.title, to_jsonb(c.tags) tags, c.document, c.license, c.hidden_at is not null hidden
      from revisions r join pages p on p.id = r.page_id join page_contents c on c.id = r.content_id where r.wiki_id = ${wiki.wikiId}`)
    expect(sorted(found)).toEqual(sorted(rows.map((row) => ({ ...row, document: JSON.stringify(row.document) }))))
    const order = history.map(({ page, number }) => page * 1000 + number)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(found.find(({ title }) => title === 'SECRET-TITLE')).toMatchObject({ hidden: true, summaryHidden: true, summary: 'SECRET-SUMMARY' })
    expect(history.filter(({ content }) => content.sameAs).length).toBeGreaterThan(4)
  })

  test('has every image with its data', async () => {
    const people = lines2people()
    const pages = lines(files, 'pages.jsonl')
    const images = lines(files, 'images.jsonl')
    const rows = await world.db.select().from(schema.files).where(eq(schema.files.wikiId, wiki.wikiId))
    expect(images).toHaveLength(rows.length)
    for (const row of rows) {
      const image = images.find(({ name, deletedAt }) => name === row.name && deletedAt === (row.deletedAt?.toISOString() ?? null))
      expect(image, row.name).toMatchObject({ description: row.description })
      const page = row.pageId ? (await world.db.select().from(schema.pages).where(eq(schema.pages.id, row.pageId)))[0] : null
      expect(pages.find(({ page }) => page === image.page)?.address ?? null).toBe(page ? (page.category ? `${page.category}:${page.name}` : page.name) : null)
      const versions = await world.db.execute<any>(sql`select v.*, ${WHO('v.author_id')} by, ${WHO('v.approved_by')} approver from file_versions v where file_id = ${row.id} order by number`)
      expect(image.versions).toHaveLength(versions.length)
      for (const [index, version] of versions.entries()) {
        const { by, approvedBy, file, ...rest } = image.versions[index]
        expect(rest).toEqual({ number: version.number, kind: version.kind, at: new Date(version.created_at).toISOString(), description: version.description, deleted: version.deleted })
        expect([people.get(by), people.get(approvedBy) ?? null]).toEqual([version.by, version.approver])
        const name = file.sameAs ? image.versions[file.sameAs - 1].file : file
        expect(files.get(name)!.equals(await buffer(await world.context.files.read(version.path))), name).toBe(true)
      }
    }
    expect(images.find(({ name }) => name === 'old-pier.png').versions.map(({ kind, file }: any) => [kind, file])).toEqual([
      ['upload', 'images/old-pier.png'], ['replace', expect.stringMatching(/^image-versions\/\d+-2\.png$/)], ['restore', { sameAs: 1 }], ['delete', { sameAs: 1 }], ['undelete', { sameAs: 1 }],
    ])
  })

  test('has a readable copy of each page that is not deleted', () => {
    const copies = [...files.keys()].filter((name) => name.startsWith('pages/'))
    const live = lines(files, 'pages.jsonl').filter(({ deletedAt }) => !deletedAt)
    expect(copies).toHaveLength(live.length)
    expect(copies).toEqual(expect.arrayContaining(['pages/tour.md', 'pages/guide/مرحبا.md', 'pages/潮の満ち引き.md', 'pages/con_.md', 'pages/guide/newer-name.md']))
    const text = files.get('pages/tour.md')!.toString()
    expect(text).toMatch(/^---\ntitle: "A tour 🏝️"\ntags: \["first-steps","guide"\]\n---\n\n/)
    const parsed = parseMarkup(text.replace(/^---\n[^]*?\n---\n\n/, ''), coreRegistry)
    const document = lines(files, 'history.jsonl').find(({ address }) => address === 'tour').content.document
    expect(parsed).toMatchObject({ ok: true, document })
    for (const name of copies) expect(files.get(name)!.toString(), name).not.toContain('SECRET')
  })

  test('has the log, without names of operators', async () => {
    const log = lines(files, 'log.jsonl')
    const pages = lines(files, 'pages.jsonl')
    const entries = []
    for (let before: string | undefined; ;) {
      const part = await world.core.log.list(wiki.ana, wiki.wikiId, { before })
      entries.push(...part.entries)
      if (!part.next) break
      before = part.next
    }
    const author = (who: unknown) => (who === 'operator' || who === null ? who : nameOf(who as number))
    const name = (who: any) => (who === 'operator' || who === null ? who : who.deleted ? null : who.name)
    expect(sorted(log.map(({ action, at, by, target, details }) => ({ action, at, by: author(by), target: author(target), details: JSON.stringify(details) }))))
      .toEqual(sorted(entries.map(({ action, at, actor, target, details: { pageId, revertId, ...details } }) => ({ action, at: at.toISOString(), by: name(actor), target: name(target), details: JSON.stringify(details) }))))
    expect(log.map(({ at }) => at)).toEqual(log.map(({ at }) => at).sort())
    expect(log.find(({ action }) => action === 'wiki-suspended')).toMatchObject({ by: 'operator', details: { reason: 'Checked' } })
    const hide = log.find(({ action }) => action === 'hide-revision')
    expect(pages.find(({ page }) => page === hide.page).address).toBe('harbour')
    expect(log.find(({ action }) => action === 'remove-page')).toMatchObject({ page: null, details: { page: 'never' } })
    expect(log.find(({ action, details }) => action === 'page-access' && details.page === 'never')).toMatchObject({ page: 'removed' })
  })

  test('names everyone who wrote something or had a role to speak of', () => {
    const people = json(files, 'people.json')
    expect(people.map(({ person }: { person: number }) => person)).toEqual(people.map((_: unknown, index: number) => index + 1))
    expect(people).toEqual(expect.arrayContaining([
      { person: expect.any(Number), name: 'ana', role: 'owner' }, { person: expect.any(Number), name: 'zed', role: 'trusted' }, { person: expect.any(Number), name: 'helper', role: 'admin' },
      { person: expect.any(Number), name: 'Élodie', role: 'admin' }, { person: expect.any(Number), name: null, role: null }, { person: expect.any(Number), name: 'vandal', role: 'member' },
    ]))
    expect(people.some(({ name }: { name: string }) => name === 'silent')).toBe(false)
  })

  test('has nothing private in any of its bytes', async () => {
    const all = Buffer.concat([...files].flatMap(([name, data]) => [Buffer.from(name), data])).toString('latin1')
    const secrets = ['WAITING-TEXT', 'REPORT-TEXT', '10.77.1.1', '@example.org']
    for (const [table, column] of await world.db.execute<any>(sql`select table_name, column_name from information_schema.columns where table_schema = 'public'
      and (column_name ~ '(hash|email|token|_id)$' or column_name in ('id', 'ip', 'network', 'path', 'address', 'key')) and table_name <> 'wikis'`).then((rows) => rows.map(({ table_name, column_name }) => [table_name, column_name]))) {
      const rows = await world.db.execute<any>(sql`select distinct ${sql.identifier(column)}::text as value from ${sql.identifier(table)} where ${sql.identifier(column)} is not null`)
      secrets.push(...rows.map(({ value }) => value).filter((value: string) => value.length > 6))
    }
    expect(secrets.length).toBeGreaterThan(200)
    expect(secrets.filter((secret) => all.includes(secret))).toEqual([])
  })

  test('can be opened by other programs', async () => {
    expect(execFileSync('unzip', ['-t', path]).toString()).toContain('No errors detected')
    const script = 'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.namelist()))'
    expect(Number(execFileSync('python3', ['-I', '-c', script, path]).toString())).toBe(files.size)
  })

  test('says what it is and who should not get it', () => {
    const text = files.get('README.txt')!.toString()
    expect(text).toContain('Skerry ⚓')
    expect(text).toMatch(/hidden/)
  })

  test('is described field by field in the documentation', async () => {
    const text = await readFile(new URL('../../../docs/archive-format.md', import.meta.url), 'utf8')
    const examples = [...text.matchAll(/```json (\S+)\n([^]*?)```/g)].map(([, name, example]) => ({ name: name!, example: JSON.parse(example!) }))
    expect(examples.map(({ name }) => name).sort()).toEqual([...files.keys()].filter((name) => /^[^/]+\.jsonl?$/.test(name)).sort())
    const keys = (value: unknown): unknown => (Array.isArray(value) ? value.slice(0, 1).map(keys) : value && typeof value === 'object' ? Object.keys(value) : typeof value)
    for (const { name, example } of examples) {
      const real = name.endsWith('.jsonl') ? lines(files, name) : [json(files, name)].flat()
      const shape = ([example].flat()[0]) as object
      expect(new Set(real.map((value) => JSON.stringify(Object.keys(value)))), name).toEqual(new Set([JSON.stringify(Object.keys(shape))]))
      if ('versions' in shape) expect(keys((shape.versions as unknown[])[0])).toEqual(keys(real[0].versions[0]))
    }
  })
})

describe('while an archive is written', () => {
  test('people go on, and it shows the wiki at one moment', async () => {
    const { core } = world
    const ana = await world.person('anabel')
    const { id } = await core.wikis.create(ana, { name: 'Busy', address: 'busy', preset: 'open' })
    const ids = await Promise.all(Array.from({ length: 30 }, async (_, index) => (await core.pages.create({ ...ana }, id, at(`p${index}`), content('v1'))).id))
    let writing = true
    const changes = (async () => {
      // Every page gets version n before any page gets version n + 1.
      for (let version = 1; writing; version++) {
        for (const pageId of ids) await core.pages.save(ana, pageId, { ...content(`v${version + 1}`), base: version })
        if (version === 1) await core.pages.delete(ana, (await core.pages.create(ana, id, at('later'), content('x'))).id, '')
      }
    })()
    await world.db.execute(sql`delete from rate_limits`)
    const target = join(folder, 'busy.zip')
    await writeArchive(world.context, id, target)
    writing = false
    await changes
    const found = await readZip(target)
    const pages = new Set(lines(found, 'pages.jsonl').map(({ page }) => page))
    const last = new Map<number, number>()
    for (const { page, number } of lines(found, 'history.jsonl')) {
      expect(pages.has(page)).toBe(true)
      last.set(page, number)
    }
    const numbers = lines(found, 'pages.jsonl').filter(({ address }) => /^p\d+$/.test(address)).map(({ page }) => last.get(page)!)
    expect(numbers).toHaveLength(30)
    expect(Math.max(...numbers) - Math.min(...numbers)).toBeLessThanOrEqual(1)
    for (const [name, data] of found) if (/^pages\/p\d+\.md$/.test(name)) expect(data.toString()).toMatch(new RegExp(`v(${Math.min(...numbers)}|${Math.max(...numbers)})\n$`))
  })

  test('an image that is removed for good is left out, and one that is lost is a problem', async () => {
    const { core } = world
    const ana = await world.person('anouk')
    const { id } = await core.wikis.create(ana, { name: 'Lost', address: 'lost', preset: 'open' })
    const pageId = (await core.pages.create(ana, id, at('p'), content('x'))).id
    await core.files.upload(ana, id, { pageId, name: 'of-page.png', description: '', data: await picture(), replace: false })
    const { id: fileId } = await core.files.upload(ana, id, { pageId: null, name: 'stays.png', description: '', data: await picture(), replace: false })
    await core.pages.delete(ana, pageId, '')
    const target = join(folder, 'lost.zip')
    const files = {
      ...world.context.files,
      async read(path: string) {
        if (pageId) await core.pages.removeForever(ana, pageId).catch(() => {})
        await core.cleanUp()
        return world.context.files.read(path)
      },
    }
    await writeArchive({ ...world.context, files }, id, target)
    expect(lines(await readZip(target), 'images.jsonl').map(({ name }) => name)).toEqual(['stays.png'])
    const [version] = await world.db.select().from(schema.fileVersions).where(eq(schema.fileVersions.fileId, fileId))
    await world.context.files.remove(version!.path)
    await expect(writeArchive(world.context, id, target)).rejects.toEqual(problem('image-missing', { message: expect.stringContaining('stays.png') }))
  })

  test('the progress goes up to the end', async () => {
    const steps: [number, number][] = []
    await writeArchive(world.context, wiki.wikiId, join(folder, 'progress.zip'), { progress: (done, total) => steps.push([done, total]) })
    expect(steps.at(-1)![0]).toBe(steps.at(-1)![1])
    expect(steps.map(([done]) => done)).toEqual(steps.map(([done]) => done).sort((a, b) => a - b))
  })
})
