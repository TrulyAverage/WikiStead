import type { Action, Role } from '@wikistead/core'

export type Rule = Exclude<Action, 'moderate' | 'manage'>

/** What the permission forms for pages and categories show for one action. */
export interface RuleView {
  action: Rule
  label: string
  /** What applies if there is no rule here. */
  inherited: { from: string; role: Role }
  roles: Role[]
  value: Role | ''
}

