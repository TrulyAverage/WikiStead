import type { Action, MemberRole, Role } from '@wikistead/core'

export const ROLE_NAMES: Record<MemberRole, string> = {
  member: 'Member', trusted: 'Trusted member', moderator: 'Moderator', admin: 'Admin', owner: 'Owner',
}

/** Who an action is open to when a role is the lowest one allowed. */
export const AUDIENCES: Record<Role, string> = {
  visitor: 'Everyone, signed in or not',
  user: 'Everyone who is signed in',
  member: 'Members',
  trusted: 'Trusted members and above',
  moderator: 'Moderators and above',
  admin: 'Admins and owners',
  owner: 'Owners only',
}

export const ACTION_NAMES: Record<Action, { label: string; help?: string }> = {
  view: { label: 'Read the wiki', help: 'Also decides who sees its members.' },
  create: { label: 'Create pages' },
  edit: { label: 'Edit pages' },
  rename: { label: 'Rename pages' },
  delete: { label: 'Delete pages' },
  upload: { label: 'Add images' },
  moderate: { label: 'Moderate', help: 'Accept requests, invite people, and look after edits.' },
  manage: { label: 'Manage', help: 'Change settings and roles.' },
}
