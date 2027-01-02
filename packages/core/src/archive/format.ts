import type { Field, PageDocument } from '@wikistead/document'
import type { ThemeValues } from '@wikistead/theme'
import type { FileEventKind } from '../files.ts'
import type { LogAction } from '../log-actions.ts'
import type { MenuEntry } from '../menu.ts'
import type { JoinPolicy, MemberRole, Overrides, Permissions } from '../permissions.ts'
import type { RevisionKind } from '../revise.ts'
import type { Lettering, License } from '../wikis.ts'

/** The version of the format. It goes up when older installations could misunderstand an archive. */
export const FORMAT = 4

/** `wiki.json` */
export interface ArchiveWiki {
  format: typeof FORMAT
  exportedAt: string
  /** The address the wiki had. */
  from: string
  name: string
  description: string
  settings: { lettering: Lettering; license: License; joinPolicy: JoinPolicy; approvals: number; permissions: Permissions }
  categories: Record<string, Overrides>
  /** The themes of categories that have one of their own. */
  categoryThemes: Record<string, number>
  /** The theme of the whole wiki. Null for an archive from before there were themes. */
  theme: number | null
  /** Null for the menu every wiki starts with. */
  menu: MenuEntry[] | null
}

export interface ArchiveThemeVersion {
  number: number
  by: number | null
  at: string
  note: string
  values: ThemeValues
}

/** A line of `themes.jsonl`. The last version is the one in use. */
export interface ArchiveTheme {
  theme: number
  name: string
  adminsOnly: boolean
  versions: ArchiveThemeVersion[]
}

/** A line of `theme-css.jsonl`, for each version of a theme that has CSS. They are in the order of themes and versions. */
export interface ArchiveThemeCss {
  theme: number
  version: number
  css: string
}

/** A line of `elements.jsonl`. */
export interface ArchiveElement {
  element: number
  name: string
  /** Names that pages can still use for it. */
  formerNames: string[]
  deletedAt: string | null
}

/** A line of `element-versions.jsonl`. The versions of an element follow each other, and the last one is in use. */
export interface ArchiveElementVersion {
  element: number
  number: number
  by: number | null
  at: string
  note: string
  label: string
  about: string
  fields: Field[]
  document: PageDocument
  css: string
}

/** An entry of `people.json`. Without a name, the account was deleted. */
export interface ArchivePerson {
  person: number
  name: string | null
  role: MemberRole | null
}

/** A line of `pages.jsonl`. */
export interface ArchivePage {
  page: number
  address: string
  oldAddresses: string[]
  overrides: Overrides
  deletedAt: string | null
}

export interface ArchiveContent {
  title: string
  tags: string[]
  theme: number | null
  document: PageDocument
  license: License
  hidden: boolean
}

/** A line of `history.jsonl`. The revisions of a page follow each other. */
export interface ArchiveRevision {
  page: number
  number: number
  kind: RevisionKind
  address: string
  by: number
  approvedBy: number | null
  at: string
  summary: string
  summaryHidden: boolean
  restoredFrom: number | null
  deleted: boolean
  /** `sameAs` is the number of an earlier revision of this page. */
  content: ArchiveContent | { sameAs: number }
}

export interface ArchiveImageVersion {
  number: number
  kind: FileEventKind
  by: number
  approvedBy: number | null
  at: string
  description: string
  deleted: boolean
  /** Where the image is in the archive. `sameAs` is the number of an earlier version of this image. */
  file: string | { sameAs: number }
}

/** A line of `images.jsonl`. */
export interface ArchiveImage {
  image: number
  name: string
  description: string
  /** The page it was uploaded for, whose view limits it follows. */
  page: number | null
  deletedAt: string | null
  versions: ArchiveImageVersion[]
}

/** A line of `log.jsonl`. */
export interface ArchiveLogEntry {
  at: string
  action: LogAction
  by: number | 'operator' | null
  target: number | null
  /** The page it is about. `removed` means that the page is gone for good. */
  page: number | 'removed' | null
  details: Record<string, unknown>
}
