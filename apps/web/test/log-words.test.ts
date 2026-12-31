import { LOG_ACTIONS, type LogAction, type LogEntry } from '@wikistead/core'
import { expect, test } from 'vitest'
import { inWords, type Piece } from '../src/lib/moderate/log-words.ts'

const at = new Date('2026-03-01T12:00:00Z')
const plain = (piece: Piece) => (typeof piece === 'string' ? piece : 'href' in piece ? piece.text : piece.name)
const fen = { name: 'fen', username: 'fen', deleted: false }
const say = (action: LogAction, details: LogEntry['details'] = {}, more: Partial<LogEntry> = {}) =>
  inWords({ id: '1', at, actor: { name: 'mara', username: 'mara', deleted: false }, action, target: fen, details, page: null, hidden: false, ...more }).sentence.map(plain).join('')

test('every action has a sentence, also for a page the reader may not open', () => {
  for (const action of Object.keys(LOG_ACTIONS) as LogAction[]) {
    expect(say(action).length, action).toBeGreaterThan(5)
    if (!['hide-revision', 'remove-page', 'page-access', 'old-address-removed', 'approved', 'declined'].includes(action)) continue
    expect(say(action, {}, { hidden: true })).toContain('a page you may not open')
    expect(say(action, {}, { hidden: true }), action).not.toMatch(/undefined|NaN/)
  }
})

test('entries read as sentences', () => {
  const until = (days: number) => new Date(at.getTime() + days * 86_400_000).toISOString()
  expect(say('blocked', { reason: 'Spam', until: until(7) })).toBe('blocked fen for a week: Spam')
  expect(say('blocked', { reason: 'Spam', until: until(12) })).toBe('blocked fen until 13 March 2026: Spam')
  expect(say('blocked', { reason: 'Spam', until: null })).toBe('blocked fen permanently: Spam')
  expect(say('role', { from: 'member', to: 'trusted' })).toBe('changed the role of fen from member to trusted member')
  expect(say('hide-revision', { page: 'tides', pageId: 'x', number: 3, content: [false, true], reason: 'An address' })).toBe('hid the text of version 3 of tides: An address')
  expect(say('approved', { kind: 'create', page: 'tides' })).toBe('approved the new page tides by fen')
  expect(say('declined-all', { changes: 1 })).toBe('declined 1 waiting change by fen')
  expect(say('reports-settled', { reports: 2, page: 'tides' }, { target: null })).toBe('settled 2 reports about tides')
})

test('changed settings are listed', () => {
  const { more } = inWords({ id: '1', at, actor: null, action: 'settings', target: null, details: { name: ['A', 'B'], edit: ['member', 'admin'], description: ['', 'x'] }, page: null, hidden: false })
  expect(more).toEqual(['Name: A, now B', 'Edit pages: Members, now Admins and owners', 'Description: empty, now x'])
})
