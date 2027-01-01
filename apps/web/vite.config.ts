import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnvFile } from 'node:process'
import adapter from '@sveltejs/adapter-node'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig, type Plugin } from 'vite'

// `pnpm dev` runs the server inside Vite, which does not pass settings from a file on to it.
const env = join(import.meta.dirname, '../../.env')
if (existsSync(env)) loadEnvFile(env)

/** Node runs these directly from source, so they stay outside the server's bundle. Browsers get some of them bundled. */
const outside: Plugin = {
  name: 'wikistead-outside',
  enforce: 'pre',
  resolveId: (id, _, { ssr }: { ssr?: boolean }) => (ssr && /^@wikistead\/(core|db|document|markup|render|theme|theme\/font-files)$/.test(id) ? { id, external: true } : null),
}

/** Workers have no document, so they need the version of this package that works without one. */
const inWorkers: Plugin = {
  name: 'wikistead-in-workers',
  enforce: 'pre',
  async resolveId(id, importer) {
    if (id !== 'decode-named-character-reference') return null
    const found = await this.resolve(id, importer, { skipSelf: true })
    return found && { ...found, id: found.id.replace('index.dom.js', 'index.js') }
  },
}

export default defineConfig({
  worker: { format: 'es', plugins: () => [inWorkers] },
  plugins: [
    outside,
    sveltekit({
      adapter: adapter(),
      csp: {
        mode: 'nonce',
        directives: {
          'default-src': ['self'],
          'base-uri': ['none'],
          'object-src': ['none'],
          // The one style attribute the framework writes. It hides the text that tells screen readers about a new screen.
          'style-src-attr': ['unsafe-hashes', 'sha256-S8qMpvofolR8Mpjy4kQvEm7m1q8clzU4dfDH0AmvZjo='],
          'frame-ancestors': ['none'],
          // hooks.server.ts adds the installation's own hosts, which are known only when the server runs.
          'form-action': ['self'],
        },
      },
    }),
  ],
})
