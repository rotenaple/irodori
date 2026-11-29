import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    // Axe runs two full jsdom documents and is slow on ARM devices/CI; the
    // default 5s budget makes the accessibility tests flaky under load.
    testTimeout: 15000,
    setupFiles: ['./tests/setup.ts'],
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['utils/**/*.ts', 'components/**/*.tsx', 'App.tsx', 'imageProcessor.worker.ts'],
      exclude: ['**/*.test.*', 'tests/**'],
    },
  },
});
