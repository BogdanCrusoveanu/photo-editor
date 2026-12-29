// Tests in a real browser, for what needs real pixels. They need no server but Vite's: whatever
// they ask of the API, they answer themselves. `npx playwright install chromium` gets the browser.

import { defineConfig } from '@playwright/test';

const PORT = 5174;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  webServer: {
    // Without `npx`, which leaves a process between Playwright and the server.
    command: `node node_modules/vite/bin/vite.js dev --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false
  }
});
