import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'
export default defineConfig({
  testDir: 'tests',
  testMatch: ['studio.spec.ts', 'proof-live.spec.ts'],
  use: {
    baseURL: 'http://127.0.0.1:4174',
    locale: 'ja-JP',
    launchOptions: {
      executablePath:
        process.env.CHROMIUM_PATH || (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined),
    },
  },
  webServer: { command: 'node build.mjs --serve', env: { PORT: '4174' }, url: 'http://127.0.0.1:4174' },
  outputDir: 'dist/test-results',
  reporter: 'list',
})
