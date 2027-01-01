import { afterEach, describe, expect, test } from 'vitest'
import { createHeavy, type Heavy } from '../src/heavy.ts'
import { problem } from './setup.ts'

let heavy: Heavy
afterEach(() => heavy.close())
const start = (more: Partial<Parameters<typeof createHeavy>[0]> = {}) => { heavy = createHeavy({ workers: 2, timeout: 1000, queue: 20, ...more }) }

const HOSTILE = '*a_ '.repeat(9000)
const content = (...lines: string[]) => ({
  title: 'T', tags: [], theme: null, document: { version: 1 as const, children: lines.map((text) => ({ type: 'paragraph', children: [{ type: 'text' as const, text }] })) },
})

describe('slow work', () => {
  test('hostile text is stopped while other pages are still read', async () => {
    start()
    const hostile = expect(heavy.parse(HOSTILE)).rejects.toEqual(problem('too-complex'))
    expect(await heavy.parse('Hello')).toMatchObject({ ok: true })
    await hostile
    expect(await Promise.all([heavy.parse('a'), heavy.parse('b'), heavy.parse('c')])).toMatchObject([{ ok: true }, { ok: true }, { ok: true }])
  })

  test('gives back problems with their line', async () => {
    start()
    expect(await heavy.parse('Hello\n\n:::box\n')).toMatchObject({ ok: false, problems: [{ line: 3 }] })
  })

  test('too much at once is refused', async () => {
    start({ workers: 1, queue: 2 })
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => heavy.parse('x')))
    expect(results.map((result) => result.status === 'fulfilled' ? 'ok' : result.reason.code)).toEqual(['ok', 'ok', 'ok', 'busy', 'busy'])
  })

  test('a merge that takes too long is left to the person', async () => {
    start({ timeout: 20 })
    const long = (step: number) => content(...Array.from({ length: 8000 }, (_, index) => String(index * step % 7)))
    const [base, mine, theirs] = [long(1), long(2), long(3)]
    expect(await heavy.merge(base, mine, theirs)).toEqual({
      ok: false, title: 'T', tags: [], theme: null, parts: [{ kind: 'conflict', mine: mine.document.children, theirs: theirs.document.children }],
    })
    await expect(heavy.compare(base, mine)).rejects.toEqual(problem('too-complex'))
  })
})
