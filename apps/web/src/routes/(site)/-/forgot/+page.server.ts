import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import type { Actions } from './$types'

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.accounts.requestReset({ email: field('email'), ip: event.getClientAddress() })
    return { email: field('email') }
  }),
}
