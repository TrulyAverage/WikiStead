import type { Actor, WikiRef, WikiView } from '@wikistead/core'

declare global {
  namespace App {
    interface Locals {
      /** Which part of the installation the request's host stands for. */
      place: { kind: 'site' } | { kind: 'wiki'; wiki: WikiRef } | { kind: 'nowhere'; address: string }
      sessionId: string | null
      actor: Actor | null
    }
    interface PageData {
      wiki?: WikiView | null
    }
    interface Error {
      code?: string
      reference?: string
      details?: Record<string, unknown>
    }
  }
}
