import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.integration.test.ts', 'tests/integration/**/*.ts'],
    environment: 'node',
    timeout: 60000,
    server: {
      deps: {
        inline: ['pino', 'pino-pretty'],
      },
    },
  },
});
