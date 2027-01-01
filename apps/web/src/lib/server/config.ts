import type { StoreOptions } from '@wikistead/core'
import { readStore } from '@wikistead/core/store-settings'

export interface Config {
  baseUrl: URL
  /** Whether people connect over https. */
  secure: boolean
  databaseUrl: string
  smtpUrl: string
  mailFrom: string
  singleWiki: boolean
  wikiLimit: number
  approveWikis: boolean
  /** Where images and archives are kept. */
  files: StoreOptions
  /** Largest image people can upload, and all images of a wiki together, in bytes. */
  uploadLimit: number
  wikiStorage: number
  /** Whether a proxy in front of the server reports the addresses of visitors. Read by server.js. */
  behindProxy: boolean
  /** Where people can get the source code, which the license requires. */
  sourceUrl: string
  /** Pages that many countries require from a public website. */
  termsUrl: string | null
  privacyUrl: string | null
  contactUrl: string | null
  /** Where the proxy and Docker ask questions, if they do. */
  statusPort: number | null
}

/** Reads settings from environment variables. Throws one error that names everything wrong with them. */
export function readConfig(env: Record<string, string | undefined>): Config {
  const problems: string[] = []
  const required = (name: string): string => {
    const value = env[name]?.trim()
    if (!value) problems.push(`${name} is missing.`)
    return value ?? ''
  }
  const flag = (name: string): boolean => {
    const value = env[name]?.trim() || 'false'
    if (value !== 'true' && value !== 'false') problems.push(`${name} must be true or false.`)
    return value === 'true'
  }

  const baseUrl = readBaseUrl(required('BASE_URL'), problems)
  const megabytes = (name: string, fallback: number, most: number): number => {
    const value = Number(env[name]?.trim() || fallback)
    if (!Number.isInteger(value) || value < 1 || value > most) problems.push(`${name} must be a whole number from 1 to ${most}.`)
    return value * 1_000_000
  }
  const link = (name: string, form: RegExp, rule: string): string | null => {
    const value = env[name]?.trim() || null
    if (value && !(form.test(value) && URL.canParse(value))) problems.push(`${name} must start with ${rule}.`)
    return value
  }
  const statusPort = Number(env.STATUS_PORT?.trim() || 0)
  if (!Number.isInteger(statusPort) || statusPort < 0 || statusPort > 65_535) problems.push('STATUS_PORT must be a number from 1 to 65535.')
  const wikiLimit = Number(env.WIKI_LIMIT?.trim() || 5)
  const config: Config = {
    baseUrl,
    secure: baseUrl.protocol === 'https:',
    databaseUrl: required('DATABASE_URL'),
    smtpUrl: required('SMTP_URL'),
    mailFrom: required('MAIL_FROM'),
    singleWiki: flag('SINGLE_WIKI'),
    wikiLimit,
    approveWikis: flag('APPROVE_WIKIS'),
    files: readStore(env, problems),
    uploadLimit: megabytes('UPLOAD_LIMIT_MB', 10, 100),
    wikiStorage: megabytes('WIKI_STORAGE_MB', 1024, 1_000_000),
    behindProxy: flag('BEHIND_PROXY'),
    sourceUrl: env.SOURCE_URL?.trim() || 'https://github.com/TrulyAverage/WikiStead',
    termsUrl: link('TERMS_URL', /^https?:\/\//, 'https://'),
    privacyUrl: link('PRIVACY_URL', /^https?:\/\//, 'https://'),
    contactUrl: link('CONTACT_URL', /^(https?:\/\/|mailto:)/, 'https:// or mailto:'),
    statusPort: statusPort || null,
  }
  if (!Number.isInteger(wikiLimit) || wikiLimit < 0) problems.push('WIKI_LIMIT must be a whole number.')
  // A wrong guess would either give all visitors one shared limit or let anyone invent addresses to get around it.
  if (config.secure && !env.BEHIND_PROXY?.trim()) {
    problems.push('BEHIND_PROXY is missing. Set it to true if a proxy adds the address of visitors to X-Forwarded-For, otherwise to false.')
  }
  if (!/^https?:\/\//.test(config.sourceUrl)) problems.push('SOURCE_URL must start with https://.')
  if (problems.length > 0) throw new Error(`WikiStead cannot start with these settings:\n${problems.map((problem) => `- ${problem}`).join('\n')}`)
  return config
}

function readBaseUrl(value: string, problems: string[]): URL {
  const url = URL.canParse(value) ? new URL(value) : null
  if (value && (!url || !/^https?:$/.test(url.protocol) || url.href !== `${url.origin}/`)) {
    problems.push('BASE_URL must be an address without a path, such as https://wikistead.example.')
  } else if (url?.protocol === 'http:' && url.hostname !== 'localhost' && !url.hostname.endsWith('.localhost')) {
    problems.push('BASE_URL must start with https://, except for localhost. Without it, passwords could be read on the way.')
  }
  return url ?? new URL('https://invalid.invalid')
}
