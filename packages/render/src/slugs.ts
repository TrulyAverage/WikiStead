/** Turns text into the part of an address after `#`. Letters and digits of every script are kept. */
export function slugify(text: string): string {
  const slug = text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  return /[\p{L}\p{N}]/u.test(slug) ? slug : 'section'
}

/** Returns a function that gives each heading of a page its own slug. */
export function createSlugger(): (text: string) => string {
  const used = new Set<string>()
  return (text) => {
    const base = slugify(text)
    let slug = base
    for (let number = 2; used.has(slug); number++) slug = `${base}-${number}`
    used.add(slug)
    return slug
  }
}
