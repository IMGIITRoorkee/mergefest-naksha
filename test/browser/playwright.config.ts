import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: '.',
  workers: 1,
  outputDir: '../../test-results',
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    serviceWorkers: 'block',
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    cwd: '../..',
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    // These tests don't look at the place pages' pictures, which are slow to make.
    env: { VITE_MAP_BASE: '/map/', PLACE_SKIP_IMAGES: '1' },
    url: baseURL,
  },
});
