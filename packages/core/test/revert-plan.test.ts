import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { type HistoryEntry, type PageState, planPage, sameState, settleAddresses } from '../src/revert-plan.ts'

const time = (second: number) => new Date(second * 1000)
const ALL = { target: 'fen', since: time(0), until: time(1000) }
const state = (contentId: string, name = 'tides', deleted = false): PageState => ({ contentId, category: '', name, deleted })
/** A history from short notes: who did it, and the state after it. */
const history = (...steps: [author: string, state: PageState, revertId?: string][]): HistoryEntry[] => {
  const pairs = (id?: string) => steps.filter(([, , revertId]) => id && revertId === id).length > 1
  return steps.map(([authorId, state, revertId], index) => ({ ...state, number: index + 1, authorId, at: time(index + 1), revertId: revertId ?? null, undone: pairs(revertId) }))
}

describe('planning a page', () => {
  test('goes back to the state before the first change', () => {
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['fen', state('b', 'high')], ['fen', state('b', 'high', true)]), ALL)).toMatchObject({ do: 'set', state: state('a') })
  })

  test('deletes a page the person began', () => {
    expect(planPage(history(['fen', state('a')], ['fen', state('b')]), ALL)).toMatchObject({ do: 'set', state: state('b', 'tides', true) })
    expect(planPage(history(['fen', state('a')], ['fen', state('a', 'tides', true)]), ALL)).toEqual({ do: 'nothing' })
  })

  test('leaves what others or a later time changed since', () => {
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['bea', state('c')]), ALL)).toMatchObject({ do: 'leave', reason: 'changed-since' })
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['fen', state('c')]), { ...ALL, until: time(2) })).toMatchObject({ do: 'leave' })
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['fen', state('c')]), { ...ALL, since: time(3) })).toMatchObject({ do: 'set', state: state('b') })
  })

  test('has nothing to do if the page is as before, even if others repaired it', () => {
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['fen', state('a')]), ALL)).toEqual({ do: 'nothing' })
    expect(planPage(history(['ana', state('a')], ['fen', state('b')], ['bea', state('a')]), ALL)).toEqual({ do: 'nothing' })
    expect(planPage(history(['ana', state('a')], ['bea', state('b')]), ALL)).toEqual({ do: 'nothing' })
  })

  test('repeats after an undo, and works again after a revert', () => {
    const undone = history(['ana', state('a')], ['fen', state('b')], ['mod', state('a'), 'r'], ['mod', state('b'), 'r'])
    expect(planPage(undone, ALL)).toMatchObject({ do: 'set', state: state('a') })
    const again = history(['ana', state('a')], ['fen', state('b')], ['mod', state('a'), 'r'], ['fen', state('c')])
    expect(planPage(again, ALL)).toMatchObject({ do: 'set', state: state('a') })
    const created = history(['fen', state('a')], ['mod', state('a', 'tides', true), 'r'], ['fen', state('a')])
    expect(planPage(created, ALL)).toMatchObject({ do: 'set', state: state('a', 'tides', true) })
  })

  test('holds for any history', async () => {
    const step = fc.record({ who: fc.constantFrom('ana', 'bea', 'fen'), content: fc.constantFrom('a', 'b', 'c', 'd'), name: fc.constantFrom('tides', 'high'), deleted: fc.boolean() })
    await fc.assert(fc.property(fc.array(step, { minLength: 1, maxLength: 30 }), fc.nat(31), (steps, since) => {
      const past = history(...steps.map(({ who, content, name, deleted }, index): [string, PageState] => [who, state(content, name, index > 0 && deleted)]))
      const range = { ...ALL, since: time(since) }
      const plan = planPage(past, range)
      const first = past.findIndex(({ authorId, number }) => authorId === 'fen' && number >= since)
      if (first === -1) return void expect(plan).toEqual({ do: 'nothing' })
      const now = past.at(-1)!
      const before: PageState = first === 0 ? { ...now, deleted: true } : past[first - 1]!
      const untouched = past.slice(first).every(({ authorId }) => authorId === 'fen')
      if (sameState(before, now)) return void expect(plan).toEqual({ do: 'nothing' })
      if (!untouched) return void expect(plan).toMatchObject({ do: 'leave' })
      if (plan.do !== 'set') throw new Error(plan.do)
      expect(sameState(plan.state, before)).toBe(true)

      // Undone, the page is as before, and the same revert can be made again.
      const at = (number: number, state: PageState): HistoryEntry => ({ ...state, number, authorId: 'mod', at: time(number), revertId: 'r', undone: true })
      const undone = [...past, at(past.length + 1, plan.state), at(past.length + 2, now)]
      expect(planPage(undone, range)).toMatchObject({ do: 'set', state: plan.state })
    }), { numRuns: 500 })
  })
})

describe('settling addresses', () => {
  const plan = (pageId: string, now: string | null, next: string | null) => ({ pageId, now: state('a', now ?? 'x', !now), next: state('a', next ?? 'x', !next) })
  const settle = (plans: ReturnType<typeof plan>[], ...taken: string[]) => settleAddresses(plans, new Set(taken.map((name) => `:${name}`)))

  test('swaps two pages, and three in a circle', () => {
    expect(settle([plan('1', 'a', 'b'), plan('2', 'b', 'a')])).toEqual({ set: ['1', '2'], leave: [] })
    expect(settle([plan('1', 'a', 'b'), plan('2', 'b', 'c'), plan('3', 'c', 'a')])).toEqual({ set: ['1', '2', '3'], leave: [] })
  })

  test('gives an address back after deleting the page made there', () => {
    expect(settle([plan('1', 'b', 'a'), plan('2', 'a', null)])).toEqual({ set: ['1', '2'], leave: [] })
  })

  test('leaves a page whose address someone else has, and those that wait for its place', () => {
    expect(settle([plan('1', 'b', 'a')], 'a')).toEqual({ set: [], leave: ['1'] })
    expect(settle([plan('3', 'd', 'c'), plan('2', 'c', 'b'), plan('1', 'b', 'a'), plan('4', 'e', 'f')], 'a')).toEqual({ set: ['4'], leave: ['3', '2', '1'] })
  })

  test('gives one address to one page only', () => {
    expect(settle([plan('1', null, 'a'), plan('2', 'b', 'a')])).toEqual({ set: ['1'], leave: ['2'] })
  })

  test('never puts two pages at one address', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f']
    await fc.assert(fc.property(fc.shuffledSubarray(names), fc.array(fc.option(fc.constantFrom(...names)), { minLength: 6, maxLength: 6 }), fc.nat(6), (now, next, outside) => {
      const plans = now.slice(outside).map((name, index) => plan(String(index), name, next[index]!))
      const { set, leave } = settle(plans, ...now.slice(0, outside))
      expect([...set, ...leave].sort()).toEqual(plans.map(({ pageId }) => pageId).sort())
      const after = [...now.slice(0, outside), ...plans.flatMap(({ pageId, now, next }) => { const at = set.includes(pageId) ? next : now; return at.deleted ? [] : [at.name] })]
      expect(new Set(after).size).toBe(after.length)
    }))
  })
})
