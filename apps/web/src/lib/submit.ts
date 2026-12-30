import type { SubmitFunction } from '$app/forms'
import { enhance } from '$app/forms'

/**
 * Sends a form without reloading the page. Pressing the button again while it is being sent does nothing. Afterwards
 * the first field with a problem, or else the message, gets the focus.
 */
export function submit({ keep = false }: { keep?: boolean } = {}) {
  let busy = false
  const send: SubmitFunction = ({ cancel }) => {
    if (busy) return cancel()
    busy = true
    return async ({ result, update }) => {
      busy = false
      if (result.type === 'redirect' && new URL(result.location, location.href).origin !== location.origin) {
        location.assign(result.location)
        return
      }
      await update({ reset: !keep && result.type === 'success' })
      if (result.type === 'failure') {
        document.querySelector<HTMLElement>('main [aria-invalid="true"], main [role="alert"]')?.focus()
      }
    }
  }
  return enhance(send)
}
