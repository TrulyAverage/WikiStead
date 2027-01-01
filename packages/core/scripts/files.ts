import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { connect, migrate } from '@wikistead/db'
import { copyFiles } from '../src/copy-files.ts'
import { openStore } from '../src/file-store.ts'
import { readDisk, readS3 } from '../src/store-settings.ts'

const words = process.argv.slice(2)
if (words[0] !== 'copy' || words.length > 2 || (words[1] && words[1] !== '--to-disk')) {
  console.error('Usage: pnpm files copy             copies all files from FILES_DIR to the bucket S3_BUCKET\n       pnpm files copy --to-disk   copies them back')
  process.exit(1)
}
if (existsSync('.env')) loadEnvFile('.env')
const problems: string[] = process.env.DATABASE_URL ? [] : ['DATABASE_URL is missing.']
const stores = [openStore(readDisk(process.env, problems)), openStore(readS3(process.env, problems))] as const
if (problems.length > 0) {
  console.error(problems.join('\n'))
  process.exit(1)
}
const [from, to] = words[1] ? [stores[1], stores[0]] : stores

const db = connect(process.env.DATABASE_URL!)
try {
  await migrate(db)
  await to.check()
  const { copied, there, missing } = await copyFiles(db, from, to, ({ copied, there }) => console.log(`${copied + there} files so far`))
  console.log(`Copied ${copied} files. ${there} were there already.`)
  if (missing.length > 0) {
    console.error(`${missing.length} files are missing where they should be:\n${missing.join('\n')}`)
    process.exitCode = 1
  }
} catch (error) {
  console.error((error as Error).message)
  process.exitCode = 1
} finally {
  await db.$client.end()
}
