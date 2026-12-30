import { expect, test } from 'vitest'
import { checkHref } from '../src/index.ts'

test.each([
  'https://a.example/x?y=1', 'http://a.example', 'mailto:a@b.example', '/', '/guide:first-steps', '/page#part',
  '#part', '/概要', '#概要', 'HTTPS://A.example',
])('accepts %j', (href) => {
  expect(checkHref(href)).toBeNull()
})

test.each([
  'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', ' https://a.example', 'data:text/html,x',
  '//evil.example', '/\\evil.example', '/a\\b', 'page', '', '#', 'https://', 'https:evil.example', 'mailto:',
  'https://a.example/a b', '/\t/evil.example', 'https://[', `/${'a'.repeat(2000)}`, '/\ud800',
])('refuses %j', (href) => {
  expect(checkHref(href)).toBeTypeOf('string')
})
