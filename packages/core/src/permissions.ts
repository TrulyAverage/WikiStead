import { invalid } from './problem.ts'

/** From least to most access. A visitor is not signed in. A user is signed in but has not joined the wiki. */
export const ROLES = ['visitor', 'user', 'member', 'trusted', 'moderator', 'admin', 'owner'] as const
export const ACTIONS = ['view', 'create', 'edit', 'rename', 'delete', 'upload', 'moderate', 'manage'] as const
const OVERRIDABLE = ['view', 'create', 'edit', 'rename', 'delete', 'upload'] as const

export type Role = typeof ROLES[number]
/** A role that is given to someone, as opposed to following from being signed in. */
export type MemberRole = Exclude<Role, 'visitor' | 'user'>
export type Action = typeof ACTIONS[number]
export type JoinPolicy = 'automatic' | 'request' | 'invitation'

/** The lowest role allowed to do each thing. */
export type Permissions = Record<Action, Role>
export type Overrides = Partial<Record<typeof OVERRIDABLE[number], Role>>

/** The lowest role each action may ever be given to. Editing without an account is never possible. */
const FLOOR: Record<Action, Role> = {
  view: 'visitor', create: 'user', edit: 'user', rename: 'user', delete: 'user', upload: 'user', moderate: 'moderator', manage: 'admin',
}

const membersOnly: Permissions = {
  view: 'visitor', create: 'member', edit: 'member', rename: 'trusted', delete: 'moderator', upload: 'member',
  moderate: 'moderator', manage: 'admin',
}

export const PRESETS: Record<'open' | 'members' | 'private', { joinPolicy: JoinPolicy; permissions: Permissions }> = {
  open: { joinPolicy: 'automatic', permissions: { ...membersOnly, create: 'user', edit: 'user', upload: 'user' } },
  members: { joinPolicy: 'request', permissions: membersOnly },
  private: { joinPolicy: 'invitation', permissions: { ...membersOnly, view: 'member' } },
}

const isAtLeast = (role: Role, needed: Role) => ROLES.indexOf(role) >= ROLES.indexOf(needed)

/** Whether a role may do something on a wiki, or on a page when its own and its category's overrides are given. */
export function can(role: Role, action: Action, wiki: Permissions, category: Overrides = {}, page: Overrides = {}): boolean {
  if (role === 'owner') return true
  const needed = (name: Action): Role => {
    if (name === 'moderate' || name === 'manage') return wiki[name]
    return page[name] ?? category[name] ?? wiki[name]
  }
  return isAtLeast(role, needed('view')) && isAtLeast(role, needed(action))
}

/** The roles an action may be given to. */
export const rolesFor = (action: Action): Role[] => ROLES.filter((role) => isAtLeast(role, FLOOR[action]))

export function checkPermissions(value: unknown): Permissions {
  const checked = checkRoles(value, ACTIONS)
  for (const action of ACTIONS) if (!checked[action]) throw invalid(action, 'Choose who may do this.')
  return checked as Permissions
}

export const checkOverrides = (value: unknown): Overrides => checkRoles(value, OVERRIDABLE)

function checkRoles(value: unknown, actions: readonly Action[]): Partial<Permissions> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid('permissions', 'Choose who may do what.')
  const checked: Partial<Permissions> = {}
  for (const [name, role] of Object.entries(value)) {
    const action = actions.find((action) => action === name)
    if (!action) throw invalid('permissions', 'This cannot be set here.')
    if (!rolesFor(action).includes(role)) throw invalid(action, 'This cannot be given to that role.')
    checked[action] = role
  }
  return checked
}

/** Whether someone may change a person's role. Owners may change every role, others only those below their own. */
export function canSetRole(actor: Role, current: Role, next: Role): boolean {
  if (!isAtLeast(current, 'member') || !isAtLeast(next, 'member')) return false
  return actor === 'owner' || (!isAtLeast(current, actor) && !isAtLeast(next, actor))
}
