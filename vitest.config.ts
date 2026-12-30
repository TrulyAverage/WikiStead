import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { defineConfig } from 'vitest/config'

if (existsSync('.env')) loadEnvFile('.env')

export default defineConfig({
  test: {
    include: ['{apps,packages}/*/test/**/*.test.ts'],
    testTimeout: 60_000,
  },
})
