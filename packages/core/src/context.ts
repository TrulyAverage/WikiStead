import type { Database } from '@wikistead/db'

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
  now?: () => Date
}

export interface Context extends Required<CoreOptions> {
  /** Lets work continue after the answer is sent. Failures are logged. */
  background(work: Promise<unknown>): void
}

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

export const later = (context: Context, milliseconds: number) => new Date(context.now().getTime() + milliseconds)
