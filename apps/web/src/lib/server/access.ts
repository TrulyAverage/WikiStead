import { type Overrides, Problem, type Role, rolesFor } from '@wikistead/core'
import type { Rule, RuleView } from '#lib/page/access.ts'
import type { Fields } from './forms.ts'

const RULES: Rule[] = ['view', 'create', 'edit', 'rename', 'delete', 'upload']

export const viewRules = (labels: Partial<Record<Rule, string>>, rules: Overrides, inherited: (action: Rule) => RuleView['inherited']): RuleView[] =>
  RULES.filter((action) => labels[action]).map((action) => ({
    action, label: labels[action]!, roles: rolesFor(action), inherited: inherited(action), value: rules[action] ?? '',
  }))

/** Reads the rules someone chose and those they saw before. Actions without a field keep what they had. */
export function readRules(field: Fields): { before: Overrides; after: Overrides } {
  let before: Overrides
  try {
    before = JSON.parse(field('before')) as Overrides
    if (typeof before !== 'object' || before === null || Array.isArray(before)) throw new Error()
  } catch {
    throw new Problem('invalid', 'This form is out of date. Reload the page and try again.')
  }
  const after: Overrides = { ...before }
  for (const action of field('actions').split(',') as Rule[]) {
    if (!RULES.includes(action)) continue
    if (field(action)) after[action] = field(action) as Role
    else delete after[action]
  }
  return { before, after }
}
