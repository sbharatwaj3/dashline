import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'shots'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/core/**/*.ts'],
    rules: {
      // The core must stay pure: no DOM, no clock, no unseeded randomness.
      'no-restricted-globals': ['error', 'window', 'document', 'localStorage', 'navigator', 'performance', 'fetch', 'requestAnimationFrame'],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random' }, { object: 'Date', property: 'now' }],
    },
  },
  {
    files: ['**/*.mjs', 'eslint.config.js'],
    languageOptions: { globals: { process: 'readonly', console: 'readonly', URL: 'readonly', setTimeout: 'readonly', fetch: 'readonly', window: 'readonly', document: 'readonly', localStorage: 'readonly', AbortSignal: 'readonly', navigator: 'readonly', getComputedStyle: 'readonly', KeyboardEvent: 'readonly' } },
  },
);
