import type { LeftReason, RevertItem } from '@wikistead/core'

const WORDS: Record<string, string> = {
  create: 'new page', edit: 'edited', rename: 'moved', delete: 'deleted', undelete: 'brought back', restore: 'older version restored', revert: 'reverted someone', upload: 'new image', replace: 'replaced',
}
/** What someone did to a page or an image, such as "Edited, moved". */
export function whatWords({ what }: Pick<RevertItem, 'what'>): string {
  const words = what.split(',').map((kind) => WORDS[kind] ?? kind).join(', ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const REASONS: Record<LeftReason, string> = {
  'changed-since': 'It was changed again since.',
  'address-taken': 'Something else has its earlier address or name.',
  'hidden-version': 'A moderator hid the version to go back to.',
  'waiting-exists': 'Its author sent a newer version.',
}
