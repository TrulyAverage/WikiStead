import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnvFile } from 'node:process'
import adapter from '@sveltejs/adapter-node'
import { sveltekit } from '@sveltejs/kit/vite'
import { defineConfig } from 'vite'

// `pnpm dev` runs the server inside Vite, which does not pass settings from a file on to it.
const env = join(import.meta.dirname, '../../.env')
if (existsSync(env)) loadEnvFile(env)

export default defineConfig({
  plugins: [
    sveltekit({
      adapter: adapter(),
      csp: {
        mode: 'nonce',
        directives: {
          'default-src': ['self'],
          'base-uri': ['none'],
          'object-src': ['none'],
          'frame-ancestors': ['none'],
          // hooks.server.ts adds the installation's own hosts, which are known only when the server runs.
          'form-action': ['self'],
        },
      },
    }),
  ],
  // Node runs these directly from source, so they stay outside the server's bundle.
  ssr: { external: ['@wikistead/core', '@wikistead/db', '@wikistead/document', '@wikistead/markup', '@wikistead/render'] },
})
