import { defineConfig, devices } from '@playwright/test'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const preview = Boolean(process.env.E2E_PREVIEW)
const crossBrowser = Boolean(process.env.E2E_CROSS_BROWSER)
// Isolate Firefox's app-data root as well as its profile on macOS.
// Does not read the installed browser's data or change any TCC/sandbox permissions.
// Upstream context: https://github.com/microsoft/playwright/issues/42768
const firefoxHome = crossBrowser && process.platform === 'darwin' ? mkdtempSync(join(tmpdir(), 'life-capital-firefox-home-')) : null
const baseURL = `http://127.0.0.1:${preview ? '4173' : '5173'}`
export default defineConfig({
  testDir: './tests',
  outputDir: process.env.E2E_OUTPUT_DIR ?? 'test-results',
  fullyParallel: true,
  use: { baseURL, trace: 'retain-on-failure', locale: 'ko-KR', colorScheme: 'light' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
    ...(crossBrowser ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'], ...(firefoxHome ? { launchOptions: { env: { ...process.env, CFFIXED_USER_HOME: firefoxHome } } } : {}) } },
      { name: 'webkit', use: { ...devices['Desktop Safari'] } },
      { name: 'mobile-webkit', use: { ...devices['iPhone 13'] } },
    ] : []),
  ],
  webServer: { command: preview ? 'npm run preview -- --port 4173' : 'npm run dev', url: baseURL, reuseExistingServer: !preview && !process.env.CI },
})
