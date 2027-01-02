import type { Action, Author, LogAction, LogEntry } from '@wikistead/core'
import { parsePageName } from '@wikistead/core/page-names'
import { LICENSE_NAMES } from '#lib/licenses.ts'
import { nameOf } from '#lib/page-path.ts'
import { ACTION_NAMES, AUDIENCES, ROLE_NAMES } from '#lib/roles.ts'

/** A part of a sentence: plain text, someone's name, or a link. */
export type Piece = string | Author | { text: string; href: string }

/** An entry in words. The sentence follows the name of whoever did it. `more` are details, one per line. */
export interface Words {
  sentence: Piece[]
  more: string[]
}

type Details = Record<string, any>

/** Looks something up by a name that may come from an archive, and so may be anything. */
const pick = <Value>(table: Record<string, Value>, key: unknown): Value | undefined => (typeof key === 'string' && Object.hasOwn(table, key) ? table[key] : undefined)

const DATE = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' })
const DAY = 86_400_000

export function lengthOf(until: unknown, at: Date): string {
  if (typeof until !== 'string') return 'permanently'
  const days = (new Date(until).getTime() - at.getTime()) / DAY
  for (const [length, name] of [[1, 'a day'], [7, 'a week'], [30, 'a month']] as const) if (Math.abs(days - length) < 0.01) return `for ${name}`
  return `until ${DATE.format(new Date(until))}`
}

const plural = (count: unknown, one: string, many = `${one}s`) => `${Number(count).toLocaleString('en-GB')} ${count === 1 ? one : many}`
const withReason = (reason: unknown): string[] => (reason ? [`: ${reason}`] : [])
const role = (name: unknown) => (pick(ROLE_NAMES, name) ?? String(name)).toLowerCase()
const audience = (name: unknown) => (name === undefined || name === null ? 'the usual people' : pick(AUDIENCES, name) ?? String(name))

/** The page or image an entry is about. */
function subject({ hidden, page, details }: LogEntry): Piece {
  if (hidden) return 'a page you may not open'
  if (typeof details.image === 'string') return { text: details.image, href: `/-/files/view/${encodeURIComponent(details.image)}` }
  const address = String(details.page ?? '')
  const parsed = parsePageName(address)
  const text = parsed ? nameOf(parsed) : address
  if (page === 'deleted') return { text, href: `/-/deleted/${details.pageId}` }
  return page === 'open' ? { text, href: address === 'home' ? '/' : encodeURI(`/${address}`) } : text
}

const RIGHTS = { view: 'Read', create: 'Create', edit: 'Edit', rename: 'Rename', delete: 'Delete', upload: 'Add images', moderate: 'Moderate', manage: 'Manage' } satisfies Record<Action, string>

/** Who may do what, before and after. */
function rights(before: Details = {}, after: Details = {}): string[] {
  return Object.entries(RIGHTS).filter(([action]) => before[action] !== after[action])
    .map(([action, label]) => `${label}: ${audience(before[action])}, now ${audience(after[action])}`)
}

const SETTINGS: Record<string, string> = { name: 'Name', description: 'Description', lettering: 'Style of the name', license: 'License', joinPolicy: 'How people join', approvals: 'Approved changes before newcomers no longer wait' }
const JOINING: Record<string, string> = { automatic: 'by themselves', request: 'by asking', invitation: 'by invitation' }
function setting(key: string, value: unknown): string {
  if (key === 'license') return pick(LICENSE_NAMES, value)?.name ?? String(value)
  if (key === 'joinPolicy') return pick(JOINING, value) ?? String(value)
  if (Object.hasOwn(ACTION_NAMES, key)) return audience(value)
  return value === '' ? 'empty' : String(value)
}

const CHANGES: Record<string, string> = { create: 'the new page ', edit: 'an edit to ', rename: 'a new address for ', upload: 'the image ', replace: 'a new version of ' }

/** A revert from before the wiki was restored from an archive cannot be opened. */
const revert = ({ revertId }: LogEntry['details'], text: string): Piece => (revertId === undefined ? text : { text, href: `/-/revert/done/${revertId}` })

/** What each action says after the name of whoever did it. */
const SENTENCES: Record<LogAction, (entry: LogEntry, target: Piece, about: Piece) => Piece[]> = {
  role: ({ details: { from, to } }, target) => ['changed the role of ', target, ` from ${role(from)} to ${role(to)}`],
  removed: ({ details }, target) => ['removed ', target, ` from the members. The role was ${role(details.from)}`],
  left: ({ details }) => [`left the wiki. The role was ${role(details.from)}`],
  invited: () => ['created an invitation'],
  'invitation-cancelled': (_, target) => ['cancelled an invitation by ', target],
  'invitation-accepted': (_, target) => ['joined with an invitation by ', target],
  'request-accepted': (_, target) => ['let ', target, ' join'],
  'request-declined': (_, target) => ['declined the request by ', target, ' to join'],
  'hide-revision': ({ hidden, details }, _, about) => {
    if (hidden) return ['hid or showed a version of ', about]
    const { number, content, summary, reason } = details as Details
    const parts = [['the text', content], ['the summary', summary]].filter(([, change]) => change).map(([name, change]) => `${change[1] ? 'hid' : 'showed'} ${name}`)
    return [`${parts.join(' and ')} of version ${number} of `, about, ...withReason(reason)]
  },
  'remove-page': ({ hidden, details }, _, about) => ['removed ', about, ` forever${hidden ? '' : `, with ${plural(details.revisions, 'version')}`}`],
  'page-access': (_, __, about) => ['changed who may do what with ', about],
  'category-access': ({ details }) => [`changed who may do what in the category ${details.category}`],
  'old-address-removed': ({ hidden, details }, _, about) => [hidden ? 'removed an old address of ' : `removed the old address ${details.address} of `, about],
  settings: () => ['changed the settings'],
  'wiki-suspended': ({ details }) => [details.wiki ? `suspended the wiki ${details.name} at ${details.wiki}` : 'suspended this wiki', ...withReason(details.reason)],
  'wiki-resumed': ({ details }) => [details.wiki ? `lifted the suspension of the wiki ${details.name} at ${details.wiki}` : 'lifted the suspension of this wiki'],
  'css-off': ({ details }) => [details.wiki ? `switched off the CSS of the wiki ${details.name} at ${details.wiki}` : 'switched off the CSS of the themes', ...withReason(details.reason)],
  'css-on': ({ details }) => [details.wiki ? `switched on the CSS of the wiki ${details.name} at ${details.wiki} again` : 'switched on the CSS of the themes again'],
  approved: ({ hidden, details }, target, about) => ['approved ', hidden ? 'work on ' : pick(CHANGES, details.kind) ?? '', about, ' by ', target],
  declined: ({ hidden, details }, target, about) => ['declined ', hidden ? 'work on ' : pick(CHANGES, details.kind) ?? '', about, ' by ', target, ...withReason(details.reason)],
  'declined-all': ({ details }, target) => [`declined ${plural(details.changes, 'waiting change')} by `, target, ...withReason(details.reason)],
  reverted: ({ details }, target) => [revert(details, 'reverted the changes'), ' by ', target],
  'revert-undone': ({ details }, target) => [revert(details, 'undid a revert'), ' of changes by ', target],
  blocked: ({ details, at }, target) => ['blocked ', target, ` ${lengthOf(details.until, at)}`, ...withReason(details.reason)],
  unblocked: (_, target) => ['lifted the block of ', target],
  'reports-settled': ({ target: person, details }, target, about) => [
    `settled ${plural(details.reports, 'report')} about `, details.wiki ? `the wiki ${details.name} at ${details.wiki}` : person ? target : about, ...withReason(details.note),
  ],
  'wiki-deleted': ({ details }) => [details.wiki ? `deleted the wiki ${details.name} at ${details.wiki}${details.now ? ' for good' : ''}` : 'deleted this wiki', ...withReason(details.reason)],
  'wiki-kept': ({ details }) => [details.wiki ? `brought back the deleted wiki ${details.name} at ${details.wiki}` : 'brought this wiki back after it was deleted'],
  'wiki-removed': ({ details }) => [`The deleted wiki ${details.name} at ${details.wiki} was removed for good`],
  restored: ({ details }) => [`restored this wiki from an archive of ${details.from} made on ${DATE.format(new Date(String(details.exported)))}`],
  menu: () => ['changed the menu'],
  'element-added': ({ details }) => [`added the element ${details.element}`],
  'element-published': ({ details }) => [`published version ${details.number} of the element ${details.element}`, ...withReason(details.note)],
  'element-renamed': ({ details }) => [`renamed the element ${details.from} to ${details.to}`],
  'element-removed': ({ details }) => [`deleted the element ${details.name}`],
  'element-restored': ({ details }) => [`restored the element ${details.name}`],
  'theme-added': ({ details }) => [`added the theme ${details.theme}`],
  'theme-changed': ({ details: { theme, name, adminsOnly } }) => [[
    name === undefined ? '' : `renamed the theme ${theme} to ${name}`,
    adminsOnly === undefined ? '' : `${adminsOnly ? 'kept' : 'opened'} the theme ${name ?? theme} ${adminsOnly ? 'for admins only' : 'to everyone who edits'}`,
  ].filter((part) => part !== '').join(' and ') || `changed the theme ${theme}`],
  'theme-published': ({ details }) => [`published version ${details.number} of the theme ${details.theme}`, ...withReason(details.note)],
  'theme-removed': ({ details }) => [`removed the theme ${details.theme}`],
  'theme-chosen': ({ details: { category, theme } }) => [theme === null ? `let the category ${category} look like the rest of the wiki` : `chose the theme ${theme} for ${category === undefined ? 'the whole wiki' : `the category ${category}`}`],
  'author-forgotten': (_, target) => ['removed the name of an author, who is now shown as ', target],
  'export-refused': ({ details }) => [`refused exports of the wiki ${details.name} at ${details.wiki}`, ...withReason(details.reason)],
  'export-allowed': ({ details }) => [`allowed exports of the wiki ${details.name} at ${details.wiki} again`],
  'wiki-approved': ({ details }) => [`approved the wiki ${details.name} at ${details.wiki}`],
  'wiki-declined': ({ details }) => [`declined the wiki ${details.name} at ${details.wiki}`],
  'account-suspended': ({ details }, target) => ['suspended the account of ', target, ...withReason(details.reason)],
  'account-resumed': (_, target) => ['lifted the suspension of ', target],
}

/** An archive can have been changed by anyone. An entry that makes no sense must not hide the others. */
export function inWords(entry: LogEntry): Words {
  try {
    return describe(entry)
  } catch {
    return { sentence: ['did something that cannot be shown'], more: [] }
  }
}

function describe(entry: LogEntry): Words {
  const { action, details, hidden } = entry
  const sentence = SENTENCES[action](entry, entry.target ?? 'someone', subject(entry)).filter((piece) => piece !== '')
  if (hidden) return { sentence, more: [] }
  if (action === 'page-access' || action === 'category-access') return { sentence, more: rights(details.before as Details, details.after as Details) }
  if (action === 'settings') {
    return { sentence, more: Object.entries(details as Record<string, [unknown, unknown]>).map(([key, [before, after]]) => `${pick(SETTINGS, key) ?? pick(ACTION_NAMES, key)?.label ?? key}: ${setting(key, before)}, now ${setting(key, after)}`) }
  }
  return { sentence, more: [] }
}
