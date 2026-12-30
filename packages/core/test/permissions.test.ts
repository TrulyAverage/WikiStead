import { describe, expect, test } from 'vitest'
import {
  ACTIONS, type Action, can, canSetRole, checkOverrides, checkPermissions, type Overrides, PRESETS, type Role, ROLES,
  rolesFor,
} from '../src/permissions.ts'
import { problem } from './setup.ts'

const OVERRIDABLE = ['view', 'create', 'edit', 'rename', 'delete', 'upload'] as const
const rank = (role: Role) => ['visitor', 'user', 'member', 'trusted', 'moderator', 'admin', 'owner'].indexOf(role)

/** The rules written out as plainly as possible, to compare with. */
function plainRules(role: Role, action: Action, category: Overrides, page: Overrides): boolean {
  if (role === 'owner') return true
  const needed = (name: Action): Role => {
    if (name !== 'moderate' && name !== 'manage') {
      if (page[name] !== undefined) return page[name]
      if (category[name] !== undefined) return category[name]
    }
    return PRESETS.members.permissions[name]
  }
  if (rank(role) < rank(needed('view'))) return false
  return rank(role) >= rank(needed(action))
}

describe('can', () => {
  test('follows the rules for every role, action and override', () => {
    const settings: (Role | undefined)[] = [undefined, ...ROLES]
    let checked = 0
    for (const action of ACTIONS) {
      for (const role of ROLES) {
        for (const onCategory of settings) for (const onPage of settings) for (const view of settings) {
          const name = action as keyof Overrides
          const category: Overrides = OVERRIDABLE.includes(name) && onCategory ? { [name]: onCategory } : {}
          const page: Overrides = { ...(OVERRIDABLE.includes(name) && onPage ? { [name]: onPage } : {}), ...(view && action !== 'view' ? { view } : {}) }
          const actual = can(role, action, PRESETS.members.permissions, category, page)
          if (actual !== plainRules(role, action, category, page)) expect.fail(JSON.stringify({ role, action, category, page, actual }))
          checked++
        }
      }
    }
    expect(checked).toBe(8 * 7 * 8 * 8 * 8)
  })

  test('presets allow exactly what the design says', () => {
    const lowest = (preset: keyof typeof PRESETS) =>
      ACTIONS.map((action) => ROLES.find((role) => can(role, action, PRESETS[preset].permissions)))
    //                            view       create    edit      rename     delete       upload    moderate     manage
    expect(lowest('open')).toEqual(['visitor', 'user', 'user', 'trusted', 'moderator', 'user', 'moderator', 'admin'])
    expect(lowest('members')).toEqual(['visitor', 'member', 'member', 'trusted', 'moderator', 'member', 'moderator', 'admin'])
    expect(lowest('private')).toEqual(['member', 'member', 'member', 'trusted', 'moderator', 'member', 'moderator', 'admin'])
    expect(Object.values(PRESETS).map((preset) => preset.joinPolicy)).toEqual(['automatic', 'request', 'invitation'])
  })
})

describe('checking what someone chose', () => {
  const base = PRESETS.open.permissions

  test('accepts valid permissions unchanged', () => {
    for (const { permissions } of Object.values(PRESETS)) expect(checkPermissions(permissions)).toEqual(permissions)
  })

  test('refuses missing, extra and unknown names', () => {
    const { edit: _, ...missing } = base
    for (const value of [null, 'open', [], missing, { ...base, fly: 'owner' }, { ...base, edit: 'king' }, { ...base, edit: 'toString' }, { ...base, edit: ['user'] }]) {
      expect(() => checkPermissions(value), JSON.stringify(value)).toThrow(problem('invalid'))
    }
  })

  test('never lets an action fall below its lowest role', () => {
    expect(rolesFor('view')).toEqual(ROLES)
    expect(rolesFor('edit')).toEqual(ROLES.slice(1))
    expect(rolesFor('moderate')).toEqual(['moderator', 'admin', 'owner'])
    expect(rolesFor('manage')).toEqual(['admin', 'owner'])
    for (const action of ACTIONS) {
      for (const role of ROLES) {
        const check = () => checkPermissions({ ...base, [action]: role })
        if (rolesFor(action).includes(role)) expect(check()[action]).toBe(role)
        else expect(check).toThrow(problem('invalid', { field: action }))
      }
    }
  })

  test('overrides may leave actions out but cannot cover moderating or managing', () => {
    expect(checkOverrides({})).toEqual({})
    expect(checkOverrides({ view: 'trusted' })).toEqual({ view: 'trusted' })
    for (const value of [{ moderate: 'owner' }, { manage: 'owner' }, { edit: 'visitor' }, { edit: undefined }, { fly: 'owner' }, []]) {
      expect(() => checkOverrides(value), JSON.stringify(value)).toThrow(problem('invalid'))
    }
  })
})

test('canSetRole lets people change only those below them, to a role below them', () => {
  for (const actor of ROLES) for (const current of ROLES) for (const next of ROLES) {
    const expected = rank(next) >= rank('member') && rank(current) >= rank('member') &&
      (actor === 'owner' || (rank(current) < rank(actor) && rank(next) < rank(actor)))
    expect(canSetRole(actor, current, next), `${actor}: ${current} to ${next}`).toBe(expected)
  }
})
