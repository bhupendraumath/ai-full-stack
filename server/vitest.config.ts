import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    env: {
      NODE_ENV: 'test',
      AI_PROVIDER: 'mock',
      DATABASE_PATH: ':memory:',
      OCR_ENABLED: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});
