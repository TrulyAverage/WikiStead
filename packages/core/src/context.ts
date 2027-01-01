import type { Database } from '@wikistead/db'
import type { FileStore, StoreOptions } from './file-store.ts'

export interface Mail {
  to: string
  subject: string
  text: string
}

export interface CoreOptions {
  db: Database
  mailer: { send(mail: Mail): Promise<void> }
  /** Address of the main domain. */
  baseUrl: URL
  /** One wiki on the main domain, without subdomains. */
  singleWiki: boolean
  /** How many wikis one account may own. */
  wikiLimit: number
  /** Whether an operator has to approve new wikis. */
  approveWikis: boolean
  /** Where images and archives are kept. */
  files: StoreOptions
  /** The largest image people can upload, in bytes. */
  uploadLimit: number
  /** How much space the images of one wiki can take up, in bytes. */
  wikiStorage: number
  now?: () => Date
}

export interface Context extends Omit<Required<CoreOptions>, 'files'> {
  files: FileStore
  /** Where images are served from. */
  filesUrl: URL
  /** Lets work continue after the answer is sent. Failures are logged. */
  background(work: Promise<unknown>): void
}

/** What exporting and restoring need. They run in a thread of their own, without the rest. */
export type TransferContext = Pick<Context, 'db' | 'files' | 'now' | 'baseUrl' | 'singleWiki' | 'uploadLimit' | 'wikiStorage' | 'approveWikis'>

/** The signed-in person a function acts for. */
export interface Actor {
  accountId: string
  username: string
  /** Whether the email address is confirmed. */
  verified: boolean
  operator: boolean
}

export const SECOND = 1000
export const MINUTE = 60 * SECOND
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

export const later = (context: Pick<Context, 'now'>, milliseconds: number) => new Date(context.now().getTime() + milliseconds)

/** Where a wiki is found. */
export const wikiUrl = ({ baseUrl, singleWiki }: Pick<CoreOptions, 'baseUrl' | 'singleWiki'>, address: string) =>
  (singleWiki ? baseUrl : new URL(`${baseUrl.protocol}//${address}.${baseUrl.host}/`)).href
