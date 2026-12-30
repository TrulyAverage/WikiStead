import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
import { coreRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { renderDocument } from '../src/index.ts'

const [source, target] = process.argv.slice(2)
if (!source || !target) {
  console.error('Usage: pnpm preview <page.md> <output.html>')
  process.exit(1)
}

const result = parseMarkup(readFileSync(source, 'utf8'), coreRegistry)
if (!result.ok) {
  for (const { line, message } of result.problems) console.error(`${source}:${line}: ${message}`)
  process.exit(1)
}

const { html, css } = renderDocument(result.document, {
  registry: coreRegistry,
  pageExists: (path) => existsSync(join(dirname(source), `${path}.md`)),
  resolveFile: (name) => readPng(join(dirname(source), name)),
})
const base = readFileSync(join(import.meta.dirname, '../src/base.css'), 'utf8')

writeFileSync(target, `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${basename(source, extname(source)).replace(/[&<]/g, '')}</title>
<style>
body { margin: 0; }
.ws-page { box-sizing: border-box; max-width: 62rem; margin: auto; padding: 2rem 1.25rem 4rem; }
${base}${css}</style>
<main class="ws-page">${html}</main>
</html>
`)

/** Embeds a PNG file. Its width and height are the first two numbers after the 16-byte header. */
function readPng(path: string): { url: string; width: number; height: number } | null {
  if (extname(path) !== '.png' || !existsSync(path)) return null
  const bytes = readFileSync(path)
  return { url: `data:image/png;base64,${bytes.toString('base64')}`, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
}
