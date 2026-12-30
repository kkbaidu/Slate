import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  workers: 2,
  use: { baseURL: 'http://localhost:5199' },
  webServer: { command: 'npx vite', url: 'http://localhost:5199', reuseExistingServer: true },
});
