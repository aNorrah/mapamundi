import { defineConfig } from '@playwright/test';

// UX checks for small screens. They run in the Chrome installed on this machine (no browser
// download) against the Astro dev server, reusing one that is already running: npm run test:ux
export default defineConfig({
  testDir: 'tests',
  timeout: 60_000,
  fullyParallel: true,
  workers: 2,
  reporter: [['list']],
  use: {
    channel: 'chrome',
    baseURL: 'http://localhost:4321/mapamundi/',
    hasTouch: true,
    isMobile: true,
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npx astro dev --port 4321',
    url: 'http://localhost:4321/mapamundi/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
