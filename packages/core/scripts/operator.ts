import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { connect, migrate } from '@wikistead/db'
import { type Core, createCore, Problem } from '../src/index.ts'

const USAGE = `Usage: pnpm operator add <username>
       pnpm operator remove <username>
       pnpm operator css-off <your username> <address of the wiki> <reason>
       pnpm operator css-on <your username> <address of the wiki>`

/** What each command does with the words after it. Returns what to say. */
const COMMANDS: Record<string, { words: number; run(core: Core, ...words: string[]): Promise<string> }> = {
  add: { words: 1, async run(core, username) { await core.operator.appoint(username!, true); return `${username} is now an operator.` } },
  remove: { words: 1, async run(core, username) { await core.operator.appoint(username!, false); return `${username} is no longer an operator.` } },
  'css-off': {
    words: 3,
    async run(core, username, address, ...reason) {
      const actor = await core.operator.named(username!)
      const wiki = await core.operator.findWiki(actor, address!)
      await core.operator.switchCssOff(actor, wiki.id, reason.join(' '))
      return `The CSS of ${wiki.name} is switched off.`
    },
  },
  'css-on': {
    words: 2,
    async run(core, username, address) {
      const actor = await core.operator.named(username!)
      const wiki = await core.operator.findWiki(actor, address!)
      await core.operator.switchCssOn(actor, wiki.id)
      return `The CSS of ${wiki.name} counts again.`
    },
  },
}

const [name = '', ...words] = process.argv.slice(2)
const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
if (!command || words.length < command.words) {
  console.error(USAGE)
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
  console.log(await command.run(core, ...words))
} catch (error) {
  if (!(error instanceof Problem)) throw error
  console.error(error.message)
  process.exitCode = 1
} finally {
  await db.$client.end()
}
