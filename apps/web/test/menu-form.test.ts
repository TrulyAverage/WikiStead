import { expect, test } from 'vitest'
import { changeLines, entriesOf, type Line, linesOf } from '../src/lib/menu-form.ts'

const link = (label: string): Line => ({ kind: 'link', label, to: label })
const inside = (label: string): Line => ({ kind: 'inside', label, to: label })
const group = (label: string): Line => ({ kind: 'group', label, to: '' })
const LINES = [link('a'), group('b'), inside('c'), inside('d'), link('e')]
const names = (command: string, lines = LINES) => changeLines(lines, command).lines.map(({ kind, label }) => (kind === 'inside' ? `-${label}` : label)).join(' ')

test('lines and entries say the same', () => {
  const entries = [{ label: 'a', to: 'a' }, { label: 'b', links: [{ label: 'c', to: 'c' }, { label: 'd', to: 'd' }] }, { label: 'e', to: 'e' }]
  expect(linesOf(entries)).toEqual(LINES)
  expect(entriesOf(LINES)).toEqual(entries)
  expect(entriesOf([inside('x')])).toEqual([{ label: 'x', to: 'x' }])
})

test('groups move with their links, links move inside their group', () => {
  expect(names('up-1')).toBe('b -c -d a e')
  expect(names('down-1')).toBe('a e b -c -d')
  expect(names('up-4')).toBe('a e b -c -d')
  expect(names('down-0')).toBe('b -c -d a e')
  expect(names('up-3')).toBe('a b -d -c e')
  for (const nothing of ['up-0', 'down-4', 'up-2', 'down-3', 'up-9', 'up-x', 'odd-1', 'in-0']) expect(names(nothing), nothing).toBe('a b -c -d e')
})

test('links go into the group above and out again', () => {
  expect(names('in-4')).toBe('a b -c -d -e')
  expect(names('out-2')).toBe('a b -d c e')
  expect(names('out-3')).toBe('a b -c d e')
})

test('lines are added and removed', () => {
  expect(names('link')).toBe('a b -c -d e ')
  expect(names('group')).toBe('a b -c -d e ')
  expect(names('add-1')).toBe('a b -c -d - e')
  expect(names('remove-2')).toBe('a b -d e')
  expect(names('remove-1')).toBe('a e')
  expect(changeLines(LINES, 'add-1').focus).toBe(4)
  expect(changeLines(LINES, 'up-4').focus).toBe(1)
  expect(changeLines(LINES, 'remove-4').focus).toBe(3)
})
