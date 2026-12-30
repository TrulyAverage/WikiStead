import type { Cookies } from '@sveltejs/kit'
import { config } from './app.ts'

/** The prefix makes browsers refuse the cookie if a neighboring subdomain tries to set it. It needs https. */
const nameOf = (name: string) => (config.secure ? `__Host-${name}` : name)
const options = () => ({ path: '/', httpOnly: true, secure: config.secure, sameSite: 'lax' }) as const

export const readCookie = (cookies: Cookies, name: string) => cookies.get(nameOf(name))
export const deleteCookie = (cookies: Cookies, name: string) => cookies.delete(nameOf(name), options())

export function setCookie(cookies: Cookies, name: string, value: string, expires: Date): void {
  cookies.set(nameOf(name), value, { ...options(), expires })
}
