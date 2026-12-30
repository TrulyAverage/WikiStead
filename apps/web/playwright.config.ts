import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { loadEnvFile } from 'node:process'
import { defineConfig } from '@playwright/test'

const env = join(import.meta.dirname, '../../.env')
if (existsSync(env)) loadEnvFile(env)

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 5_000 },
  reporter: 'list',
  use: { actionTimeout: 5_000, navigationTimeout: 8_000, launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} },
})
