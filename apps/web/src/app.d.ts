import type { Actor, WikiRef, WikiView } from '@wikistead/core'

declare global {
  namespace App {
    interface Locals {
      /** Which part of the installation the request's host stands for. */
      place: { kind: 'site' } | { kind: 'wiki'; wiki: WikiRef } | { kind: 'files' } | { kind: 'nowhere'; address: string }
      sessionId: string | null
      /** Rules of the wiki page on this screen, for a style element. */
      pageCss: string | null
      /** Lets the code editor add its styles. */
      styleNonce: string | null
      actor: Actor | null
    }
    interface PageData {
      wiki?: WikiView | null
      page?: unknown
    }
    interface Error {
      code?: string
      reference?: string
      details?: Record<string, unknown>
    }
  }
}
