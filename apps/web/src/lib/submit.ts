import type { ActionResult, SubmitFunction } from '$app/forms'
import { enhance } from '$app/forms'

interface Options {
  /** Whether what was typed stays in the form after it was sent. */
  keep?: boolean
  /** Whether the data of the screen is loaded again after an action that worked. */
  refresh?: boolean
  before?(): void
  /** Called instead of showing an error screen, which would throw away the form. */
  failed?(message: string): void
  after?(result: ActionResult): void
}

/**
 * Sends a form without reloading the page. Pressing the button again while it is being sent does nothing. Afterwards
 * the first field with a problem, or else the message, gets the focus.
 */
export function submit({ keep = false, refresh = true, before, failed, after }: Options = {}) {
  let busy = false
  const send: SubmitFunction = ({ cancel }) => {
    if (busy) return cancel()
    busy = true
    before?.()
    return async ({ result, update }) => {
      busy = false
      if (failed && result.type === 'error') return failed(result.status ? result.error?.message ?? 'Something went wrong on our side.' : 'The website cannot be reached. Check your connection, then try again.')
      after?.(result)
      if (result.type === 'redirect' && new URL(result.location, location.href).origin !== location.origin) {
        location.assign(result.location)
        return
      }
      await update({ reset: !keep && result.type === 'success', refreshAll: refresh && result.type === 'success' })
      if (result.type === 'failure') {
        document.querySelector<HTMLElement>('main [aria-invalid="true"], main [role="alert"]')?.focus()
      }
    }
  }
  return enhance(send)
}
