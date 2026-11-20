import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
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
