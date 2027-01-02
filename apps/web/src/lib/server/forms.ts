import { type ActionFailure, fail, isRedirect, type RequestEvent } from '@sveltejs/kit'
import { parseCategory, Problem, type Seen } from '@wikistead/core'

/** What a form gets back. `values` are the answers to show again. */
export interface FormResult {
  /** Which form on the screen this is about. */
  action: string
  problem?: { code: string; message: string; field?: string; details: Record<string, unknown> }
  values?: Record<string, string>
  done?: Record<string, unknown>
}

export type Fields = (name: string) => string

const STATUS: Record<string, number> = {
  'signed-out': 401, hidden: 403, 'viewers-change': 409, 'not-allowed': 403, private: 403, unverified: 403, 'wiki-pending': 403, 'no-wiki': 404, 'too-many-attempts': 429,
  'mail-failed': 502, 'no-page': 404, 'no-file': 404, 'no-revision': 404, conflict: 409, 'page-exists': 409, 'old-address': 409, 'file-exists': 409, 'settings-changed': 409, 'change-outdated': 409, 'waiting-exists': 409, 'no-change': 404, 'no-person': 404, 'no-revert': 404, 'already-undone': 409, 'already-settled': 409, 'already-suspended': 409, 'account-suspended': 403, 'no-account': 404, blocked: 403, newcomer: 403, 'wiki-suspended': 403, 'wiki-deleted': 410, 'wiki-restoring': 503, busy: 503,
  'file-too-large': 413, 'storage-full': 507, 'no-export': 404, 'export-refused': 403, 'export-running': 409, 'not-deleted': 409, 'no-owner': 409,
  'theme-file-too-large': 413, 'no-theme': 404, 'no-version': 404, 'draft-changed': 409, 'no-element': 404, 'element-published': 409, 'theme-published': 409,
  'no-transfer': 404, 'restore-running': 409, 'archive-too-large': 413, 'no-room': 507,
}
export const statusOf = (problem: Problem) => STATUS[problem.code] ?? 400

/** What a form gets back after a problem. */
export function failure(error: Problem, action: string, values: Record<string, string>): ActionFailure<FormResult> {
  const { code, message, field, details } = error
  return fail(statusOf(error), { action, problem: { code, message, ...(field ? { field } : {}), details }, values })
}

/**
 * Makes a form action. Problems go back to the form together with what was typed. Fields whose names contain
 * "password" are never sent back.
 */
export function formAction<Event extends RequestEvent>(run: (event: Event, fields: Fields, data: FormData) => Promise<Record<string, unknown> | void>) {
  return async (event: Event): Promise<FormResult | ActionFailure<FormResult>> => {
    const action = [...event.url.searchParams.keys()].find((key) => key.startsWith('/'))?.slice(1) ?? 'default'
    const data = await event.request.formData()
    const fields: Fields = (name) => {
      const value = data.get(name)
      return typeof value === 'string' ? value : ''
    }
    try {
      return { action, done: await run(event, fields, data) ?? {} }
    } catch (error) {
      if (isRedirect(error) || !(error instanceof Problem)) throw error
      const values: Record<string, string> = {}
      for (const [name, value] of data) if (typeof value === 'string' && !/password|current/i.test(name)) values[name] = value
      return failure(error, action, values)
    }
  }
}

/** Reads the name of a category or tag from an address. One that cannot exist is kept, and nothing is found for it. */
export const readGroup = (text: string): string => (text && (parseCategory(text) ?? text.replaceAll('\0', '?')))

export const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/

/** Reads a waiting change and its version, as `writeSeen` writes them. */
export function readSeen(text: string): Seen | undefined {
  const [id = '', version = ''] = text.split(':')
  return UUID.test(id) && /^\d{1,9}$/.test(version) ? { id, version: Number(version) } : undefined
}
export const writeSeen = ({ id, version }: Seen) => `${id}:${version}`

/** Reads an id from a form. Forms made by WikiStead always contain a valid one. */
export function readId(fields: Fields, name: string): string {
  const id = fields(name)
  if (!UUID.test(id)) throw new Problem('invalid', 'This form is out of date. Reload the page and try again.')
  return id
}
