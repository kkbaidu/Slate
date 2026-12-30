import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  fullyParallel: false,
  use: { baseURL: 'http://localhost:5210', trace: 'retain-on-failure' },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  // Builds first: these tests run the app the way it would ship. Next fixes the API address at build time.
  webServer: { command: 'API_URL=http://127.0.0.1:5211 pnpm build && node scripts/e2e-server.ts', url: 'http://localhost:5210/sign-in', reuseExistingServer: false, timeout: 180_000,
    // Lets the server stop its database and web app instead of being cut off.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 } },
});
