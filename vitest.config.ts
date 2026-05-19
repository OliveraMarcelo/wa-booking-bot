import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'src/**/__tests__/**/*.ts', 'tests/unit/**/*.ts'],
    exclude: ['src/**/*.integration.test.ts', 'src/**/*.e2e.test.ts', 'tests/integration/**/*.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/server.ts'],
    },
    server: {
      deps: {
        inline: ['pino', 'pino-pretty'],
      },
    },
  },
});
