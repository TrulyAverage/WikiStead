import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { connect, migrate } from '@wikistead/db'
import { createCore, Problem } from '../src/index.ts'

const [command, username] = process.argv.slice(2)
if ((command !== 'add' && command !== 'remove') || !username) {
  console.error('Usage: pnpm operator add <username>\n       pnpm operator remove <username>')
  process.exit(1)
}
if (existsSync('.env')) loadEnvFile('.env')
if (!process.env.DATABASE_URL) {
  console.error('Set DATABASE_URL, for example in a file named .env.')
  process.exit(1)
}

const db = connect(process.env.DATABASE_URL)
try {
  await migrate(db)
  const core = createCore({
    db, mailer: { send: async () => {} }, baseUrl: new URL('http://localhost'), singleWiki: false, wikiLimit: 0, approveWikis: false,
    files: { kind: 'disk', folder: '.' }, uploadLimit: 0, wikiStorage: 0,
  })
  await core.operator.appoint(username, command === 'add')
  console.log(command === 'add' ? `${username} is now an operator.` : `${username} is no longer an operator.`)
} catch (error) {
  if (!(error instanceof Problem)) throw error
  console.error(error.message)
  process.exitCode = 1
} finally {
  await db.$client.end()
}
