import type { Actor, WikiRef, WikiView } from '@wikistead/core'
import type { Draft } from '#lib/server/editing.ts'
import type { Rendered, Shown } from '#lib/server/pages.ts'

declare global {
  namespace App {
    interface Locals {
      /** Which part of the installation the request's host stands for. */
      place: { kind: 'site' } | { kind: 'wiki'; wiki: WikiRef } | { kind: 'files' } | { kind: 'nowhere'; address: string }
      sessionId: string | null
      /** Rules of the wiki page on this screen, for a style element. */
      pageCss: string | null
      /** CSS of elements that are not published, for a style element before the theme. */
      elementCss: string | null
      /** Style sheets of the wiki's own elements on this screen, for `elementAddress`. */
      elementSheets: string[]
      /** Versions of the themes this screen needs. That of the page counts before that of the wiki, and null means none. */
      theme: { page?: string | null; wiki?: string | null }
      /** What was sent from an editor, which the screen that answers shows again. */
      draft?: Draft
      actor: Actor | null
    }
    interface PageData {
      wiki?: WikiView | null
      counts?: { waiting: number; reports: number } | null
      page?: unknown
      /** Whether the screen has the look of the wiki. */
      area?: boolean
      /** Whether the screen is for reading a page. */
      reading?: boolean
      /** The rendered page on the screen. */
      body?: Rendered | null
      /** The theme of the wiki or the page, and whether this person turned themes off. */
      look?: Shown | null
    }
    interface Error {
      code?: string
      reference?: string
      details?: Record<string, unknown>
    }
  }
}
