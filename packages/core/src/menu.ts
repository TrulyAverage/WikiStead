import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { enter, type WikiRow, writeLog } from './access.ts'
import type { Actor, Context } from './context.ts'
import { formatPageName, parsePageName } from './page-names.ts'
import { invalid, Problem } from './problem.ts'
import { fingerprint } from './versions.ts'

const { wikis } = schema

export interface MenuLink {
  label: string
  /** The address of a page such as `guide:first-steps`, a path such as `/-/changes`, or an address that starts with `https:`. */
  to: string
}
/** A link, or a name under which there are more links. */
export type MenuEntry = MenuLink | { label: string; links: MenuLink[] }

export const MOST_LINKS = 60
const MOST_LABEL = 60
const MOST_ADDRESS = 500

/** The menu of a wiki whose admins have not made one. */
const USUAL: MenuEntry[] = [{ label: 'Pages', to: '/-/pages' }, { label: 'Recent changes', to: '/-/changes' }, { label: 'Members', to: '/-/members' }]

export const menuOf = ({ menu }: Pick<WikiRow, 'menu'>): MenuEntry[] => (menu as MenuEntry[] | null) ?? USUAL

/** Reads where a link leads. Returns null for everything that could do more than open a page or a secure website. */
function readTarget(text: string): string | null {
  const to = text.trim()
  if (to === '' || to.length > MOST_ADDRESS || /[\s\\\p{Cc}]/u.test(to) && !/^[^/]*$/.test(to)) return null
  if (/^https:\/\//i.test(to)) {
    const url = URL.parse(to)
    return url && url.protocol === 'https:' && url.username === '' && url.password === '' ? url.href : null
  }
  if (/^\/-\//.test(to)) {
    const url = URL.parse(to, 'https://wiki.invalid')
    return url && url.host === 'wiki.invalid' && /^\/-\/[^/]/.test(url.pathname) ? url.pathname + url.search + url.hash : null
  }
  if (to === '/') return 'home'
  const page = parsePageName(to.replace(/^\/(?!\/)/, ''))
  return page && formatPageName(page)
}

/** Checks a menu and brings it into the form it is stored in. Problems name the field by its place among all entries, line by line. */
export function checkMenu(value: unknown): MenuEntry[] {
  let line = -1
  let links = 0
  const wrong = () => invalid('menu', 'This form is out of date. Reload the page and try again.')

  function readLabel(entry: unknown): { label: string; entry: Record<string, unknown> } {
    line++
    if (!entry || typeof entry !== 'object' || !('label' in entry) || typeof entry.label !== 'string') throw wrong()
    const label = entry.label.normalize('NFC').trim()
    if (label === '') throw invalid(`label-${line}`, 'Every link and every group needs a name.')
    if (label.length > MOST_LABEL) throw invalid(`label-${line}`, `A name can have at most ${MOST_LABEL} characters.`)
    if (/\p{Cc}/u.test(label) || !label.isWellFormed()) throw invalid(`label-${line}`, 'Use letters, digits and punctuation.')
    return { label, entry: entry as Record<string, unknown> }
  }
  function readLink(label: string, { to }: Record<string, unknown>): MenuLink {
    if (typeof to !== 'string') throw wrong()
    const target = readTarget(to)
    if (!target) throw invalid(`to-${line}`, `"${label}" needs the address of a page such as guide:first-steps, a path such as /-/changes, or an address that starts with https://.`)
    if (++links > MOST_LINKS) throw invalid('menu', `A menu can have at most ${MOST_LINKS} links.`)
    return { label, to: target }
  }

  if (!Array.isArray(value)) throw wrong()
  return value.map((item) => {
    const { label, entry } = readLabel(item)
    if (!('links' in entry)) return readLink(label, entry)
    if (!Array.isArray(entry.links)) throw wrong()
    if (entry.links.length === 0) throw invalid(`label-${line}`, `The group "${label}" has no links. Add one below it, or remove the group.`)
    return {
      label,
      links: entry.links.map((item) => {
        const { label, entry } = readLabel(item)
        if ('links' in entry) throw invalid(`label-${line}`, `"${label}" is a group inside another group. Only links can be in a group.`)
        return readLink(label, entry)
      }),
    }
  })
}

export function createMenu(context: Context) {
  const { db } = context
  return {
    /** The menu for the screen that changes it. `usual` says that nobody has made one. */
    async read(actor: Actor | null, wikiId: string): Promise<{ entries: MenuEntry[]; usual: boolean; version: number }> {
      const { wiki } = await enter(db, actor, wikiId, 'manage')
      return { entries: menuOf(wiki), usual: wiki.menu === null, version: wiki.menuVersion }
    },

    /** Saves the menu, or goes back to the usual one. `version` is the one the person saw, so that nobody's change is overwritten unseen. */
    async save(actor: Actor | null, wikiId: string, entries: unknown, version: number): Promise<void> {
      await db.transaction(async (tx) => {
        const { wiki } = await enter(tx, actor, wikiId, 'manage', { lock: true })
        const menu = entries === null ? null : checkMenu(entries)
        if (version !== wiki.menuVersion) {
          throw new Problem('settings-changed', 'Someone else changed the menu in the meantime.', { details: { entries: menuOf(wiki), version: wiki.menuVersion } })
        }
        if (fingerprint(menu) === fingerprint(wiki.menu)) return
        await tx.update(wikis).set({ menu, menuVersion: version + 1 }).where(eq(wikis.id, wikiId))
        await writeLog(tx, { wikiId, actor, action: 'menu', details: {}, at: context.now() })
      })
    },
  }
}
