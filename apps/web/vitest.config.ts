import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    globalSetup: ['tests/support/postgres.globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
