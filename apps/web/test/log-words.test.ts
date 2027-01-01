import { LOG_ACTIONS, type LogAction, type LogEntry } from '@wikistead/core'
import { expect, test } from 'vitest'
import { inWords, type Piece } from '../src/lib/moderate/log-words.ts'

const at = new Date('2026-03-01T12:00:00Z')
const plain = (piece: Piece) => (typeof piece === 'string' ? piece : 'href' in piece ? piece.text : piece.name)
const fen = { name: 'fen', username: 'fen', deleted: false, imported: false }
const say = (action: LogAction, details: LogEntry['details'] = {}, more: Partial<LogEntry> = {}) =>
  inWords({ id: '1', at, actor: { name: 'mara', username: 'mara', deleted: false, imported: false }, action, target: fen, details, page: null, hidden: false, imported: false, ...more }).sentence.map(plain).join('')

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
  expect(say('theme-changed', { theme: 'Night', name: 'Dark' })).toBe('renamed the theme Night to Dark')
  expect(say('theme-changed', { theme: 'Night', adminsOnly: true })).toBe('kept the theme Night for admins only')
  expect(say('theme-published', { theme: 'Night', number: 3, note: 'Larger text' })).toBe('published version 3 of the theme Night: Larger text')
  expect(say('theme-chosen', { theme: 'Night' })).toBe('chose the theme Night for the whole wiki')
  expect(say('theme-chosen', { theme: 'Night', category: 'tale' })).toBe('chose the theme Night for the category tale')
  expect(say('theme-chosen', { theme: null, category: 'tale' })).toBe('let the category tale look like the rest of the wiki')
  expect(say('reports-settled', { reports: 2, page: 'tides' }, { target: null })).toBe('settled 2 reports about tides')
})

test('changed settings are listed', () => {
  const { more } = inWords({ id: '1', at, actor: null, action: 'settings', target: null, details: { name: ['A', 'B'], edit: ['member', 'admin'], description: ['', 'x'] }, page: null, hidden: false, imported: false })
  expect(more).toEqual(['Name: A, now B', 'Edit pages: Members, now Admins and owners', 'Description: empty, now x'])
})

test('restoring a wiki and removing a name are told in full', () => {
  expect(say('restored', { from: 'https://skerry.example/', exported: '2026-02-03T04:05:06.000Z' })).toBe('restored this wiki from an archive of https://skerry.example/ made on 3 February 2026')
  expect(say('author-forgotten', {}, { target: { ...fen, name: 'Former author', imported: true } })).toBe('removed the name of an author, who is now shown as Former author')
})

test('a revert from an archive leads nowhere', () => {
  const pieces = (details: LogEntry['details']) => inWords({ id: '1', at, actor: null, action: 'reverted', target: fen, details, page: null, hidden: false, imported: true }).sentence
  expect(pieces({})[0]).toBe('reverted the changes')
  expect(pieces({ revertId: 'x' })[0]).toEqual({ text: 'reverted the changes', href: '/-/revert/done/x' })
})

test('whatever an archive says in its log, the log can be read', () => {
  const odd: unknown[] = [null, 7, true, 'constructor', '__proto__', [], ['toString', 'valueOf'], {}, { toString: 1, valueOf: 2 }]
  const keys = ['from', 'to', 'until', 'content', 'summary', 'reason', 'number', 'revisions', 'kind', 'page', 'image', 'before', 'after', 'changes', 'reports', 'wiki', 'name', 'exported', 'category', 'address', 'edit', 'constructor']
  for (const action of [...Object.keys(LOG_ACTIONS), 'constructor', 'unheard-of'] as LogAction[]) {
    for (const value of odd) {
      const words = inWords({ id: '1', at, actor: null, action, target: null, details: Object.fromEntries(keys.map((key) => [key, value])) as LogEntry['details'], page: null, hidden: false, imported: true })
      const text = [...words.sentence.map(plain), ...words.more].join(' ')
      expect(text, `${action} ${JSON.stringify(value)}`).not.toMatch(/function|native code|Invalid Date/)
      expect(words.sentence.length).toBeGreaterThan(0)
    }
  }
})
