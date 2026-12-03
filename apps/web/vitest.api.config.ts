import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/api/**/*.test.ts'],
    globalSetup: ['tests/support/server.globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
