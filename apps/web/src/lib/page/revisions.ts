import type { FileEventKind, RevisionView, WaitingChange } from '@wikistead/core'
import { nameOf } from '#lib/page-path.ts'

/** What happened, in words. */
export function eventName({ kind, address, restoredFrom }: Pick<RevisionView, 'kind' | 'address' | 'restoredFrom'>): string {
  switch (kind) {
    case 'create': return 'Created'
    case 'edit': return 'Edited'
    case 'rename': return address ? `Renamed to ${nameOf(address)}` : 'Renamed'
    case 'delete': return 'Deleted'
    case 'undelete': return 'Brought back'
    case 'restore': return `Restored version ${restoredFrom}`
    case 'revert': return 'Reverted'
  }
}

export const FILE_EVENTS: Record<FileEventKind, string> = {
  upload: 'Added image', replace: 'Replaced image', restore: 'Restored an older image', delete: 'Deleted image', undelete: 'Brought back image', revert: 'Reverted image',
}

/** What someone wants to change, in words. */
export const waitingName = ({ kind, to }: Pick<WaitingChange, 'kind' | 'to'>): string => ({
  create: 'New page', edit: 'Edit', rename: `Move to ${to ? nameOf(to) : ''}`, upload: 'New image', replace: 'New version of an image',
})[kind]

/** Reads the number of a version from an address. Null if it is none. */
export const readNumber = (text: string | null | undefined): number | null => (/^[1-9]\d{0,7}$/.test(text ?? '') ? Number(text) : null)
