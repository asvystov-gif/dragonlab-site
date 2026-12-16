import { defineConfig } from 'vite';

// Relative base: the game is served from /game/ on the site.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', target: 'es2022' },
});
