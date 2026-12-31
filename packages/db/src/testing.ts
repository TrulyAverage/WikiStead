import { createHash, randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import postgres from 'postgres'
import { connect, type Database, migrate } from './index.ts'

export interface TestDatabase {
  db: Database
  url: string
  close(): Promise<void>
}

const LOCK = 7_291_014

/**
 * Creates an empty, up-to-date database that nothing else uses. It is copied from a template, which is made once for
 * each state of the migrations. Needs `TEST_DATABASE_URL`, for a user who may create databases. With `bare`, it has no
 * tables, for tests of the migrations themselves.
 */
export async function createTestDatabase({ bare = false } = {}): Promise<TestDatabase> {
  const adminUrl = process.env.TEST_DATABASE_URL
  if (!adminUrl) throw new Error('Set TEST_DATABASE_URL to a PostgreSQL server for tests. See the README.')
  const urlOf = (name: string) => Object.assign(new URL(adminUrl), { pathname: `/${name}` }).href

  const template = `wikistead_template_${migrationsHash()}`
  const name = `wikistead_test_${randomUUID().replaceAll('-', '')}`

  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} })
  try {
    await admin`select pg_advisory_lock(${LOCK})`
    const [existing] = bare ? [true] : await admin`select 1 from pg_database where datname = ${template}`
    if (!existing) {
      // Built under another name first, so that an interrupted run cannot leave a half-finished template.
      const draft = `${template}_draft`
      await admin.unsafe(`drop database if exists ${draft}`)
      await admin.unsafe(`create database ${draft}`)
      const db = connect(urlOf(draft), { max: 1 })
      await migrate(db).finally(() => db.$client.end())
      await admin.unsafe(`alter database ${draft} rename to ${template}`)
    }
    await admin.unsafe(`create database ${name} template ${bare ? 'template1' : template}`)
  } finally {
    await admin.end()
  }

  const db = connect(urlOf(name), { max: 20 })
  return {
    db,
    url: urlOf(name),
    async close() {
      await db.$client.end()
      const admin = postgres(adminUrl, { max: 1, onnotice: () => {} })
      await admin.unsafe(`drop database if exists ${name} with (force)`).finally(() => admin.end())
    },
  }
}

/** Turns off one limit on how often something may be tried, for tests that are about something else. */
export async function ignoreLimit(db: Database, prefix: string): Promise<void> {
  await db.$client.unsafe(`
    create function ignore_limit() returns trigger language plpgsql as $$ begin new.count := 0; return new; end $$;
    create trigger ignore_limit before insert or update on rate_limits for each row when (new.key like '${prefix}%') execute function ignore_limit();
  `)
}

function migrationsHash(): string {
  const folder = join(import.meta.dirname, '../migrations')
  const hash = createHash('sha256')
  for (const file of readdirSync(folder).filter((file) => file.endsWith('.sql')).sort()) hash.update(readFileSync(join(folder, file)))
  return hash.digest('hex').slice(0, 12)
}
