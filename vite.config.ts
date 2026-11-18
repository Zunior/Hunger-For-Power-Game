import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative asset paths, so the same build loads from a web server and from the Android shell.
  base: './',
  build: { target: 'es2022' },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
