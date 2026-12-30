import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { coreElements, coreRegistry, type PageNode } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { afterAll, beforeAll, expect, test } from 'vitest'

const root = join(import.meta.dirname, '../../..')
const script = join(root, 'packages/render/scripts/preview.ts')
const tour = join(root, 'examples/tour.md')
let folder: string

beforeAll(() => { folder = mkdtempSync(join(tmpdir(), 'wikistead-')) })
afterAll(() => rmSync(folder, { recursive: true }))

test('the example page uses every element', () => {
  const result = parseMarkup(readFileSync(tour, 'utf8'), coreRegistry)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  const used = new Set<string>()
  const visit = (node: PageNode) => {
    used.add(node.type)
    if ('children' in node) node.children?.forEach(visit)
  }
  result.document.children.forEach(visit)
  expect(coreElements.map((element) => element.type).filter((type) => !used.has(type))).toEqual([])
})

test('writes one self-contained file', () => {
  const output = join(folder, 'tour.html')
  execFileSync(process.execPath, [script, tour, output])
  const html = readFileSync(output, 'utf8')
  expect(html).toContain('<title>tour</title>')
  expect(html).toContain('src="data:image/png;base64,')
  expect(html).toContain('.ws-infobox')
  expect(html).toContain('.ws-v1{')
  expect(html).not.toMatch(/<link|<script|src="http/)
})

test('reports mistakes with their place and fails', () => {
  const file = join(folder, 'broken.md')
  writeFileSync(file, 'a\n\n:::box\n')
  const result = spawnSync(process.execPath, [script, file, join(folder, 'broken.html')], { encoding: 'utf8' })
  expect(result.status).toBe(1)
  expect(result.stderr).toContain(`${file}:3: This box is never closed.`)
})
