import { defineConfig, devices } from '@playwright/test';

process.env.TEST_SERVER_PORT ??= String(45000 + Math.floor(Math.random() * 5000));

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/support/server.globalSetup.ts',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  reporter: [['list']],
  use: {
    ...devices['iPhone 15'],
    browserName: 'chromium',
    baseURL: `http://127.0.0.1:${process.env.TEST_SERVER_PORT}`,
    trace: 'off',
  },
});
