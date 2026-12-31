import type { FileEventKind, RevisionView } from '@wikistead/core'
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
  }
}

export const FILE_EVENTS: Record<FileEventKind, string> = {
  upload: 'Added image', replace: 'Replaced image', restore: 'Restored an older image', delete: 'Deleted image', undelete: 'Brought back image',
}

/** Reads the number of a version from an address. Null if it is none. */
export const readNumber = (text: string | null | undefined): number | null => (/^[1-9]\d{0,7}$/.test(text ?? '') ? Number(text) : null)
