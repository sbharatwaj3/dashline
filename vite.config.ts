import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './', // relative paths so dist/ works from any sub-folder or host
  build: { target: 'es2022', assetsInlineLimit: 0 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});
