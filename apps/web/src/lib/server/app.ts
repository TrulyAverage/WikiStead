import { type EventEmitter, once } from 'node:events'
import { type Core, createCore, describe, openStore, removeLeftFolders } from '@wikistead/core'
import { connect, migrate } from '@wikistead/db'
import { createTransport } from 'nodemailer'
import { type Config, readConfig } from './config.ts'
import { createStatus } from './status.ts'

const CLEAN_UP_EVERY = 10 * 60 * 1000

export let config: Config
export let core: Core

/** Reads the settings, brings the database up to date and prepares everything requests need. */
export async function start(env: Record<string, string | undefined>): Promise<void> {
  config = readConfig(env)
  const db = connect(config.databaseUrl)
  await migrate(db)
  await openStore(config.files).check()
  const transport = createTransport(
    { url: config.smtpUrl, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 }, { from: config.mailFrom },
  )
  core = createCore({
    db,
    mailer: { send: async (mail) => void await transport.sendMail(mail) },
    baseUrl: config.baseUrl,
    singleWiki: config.singleWiki,
    wikiLimit: config.wikiLimit,
    approveWikis: config.approveWikis,
    files: config.files,
    uploadLimit: config.uploadLimit,
    wikiStorage: config.wikiStorage,
  })
  await removeLeftFolders()
  core.startJobs(config.databaseUrl)
  // Pages from before there was a search become findable while the server already answers.
  void core.search.fill().catch((error) => console.error('Preparing the search failed:', describe(error)))
  setInterval(() => void core.cleanUp().catch((error) => console.error('Cleaning up failed:', describe(error))), CLEAN_UP_EVERY).unref()
  if (config.statusPort !== null) {
    const { baseUrl, singleWiki, statusPort } = config
    const status = createStatus({ baseUrl, singleWiki, healthy: core.healthy, wikiExists: async (address) => await core.wikis.find(address) !== null })
    status.listen(statusPort)
    await once(status, 'listening')
  }
  const events: EventEmitter = process
  events.on('wikistead:stop', (exit: () => void) => void core.close().then(() => core.settled()).then(exit))
}

/** Address of a wiki, or of a path on it. */
export function wikiUrl(address: string, path = '/'): string {
  if (config.singleWiki) return new URL(path, config.baseUrl).href
  const { protocol, host } = config.baseUrl
  return new URL(path, `${protocol}//${address}.${host}`).href
}

export const siteUrl = (path = '/') => new URL(path, config.baseUrl).href
