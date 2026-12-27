// The TV test page (/test) is built on its own, for browsers back to about 2017, so that even an old
// smart TV can open it. The game's own build (vite.config.js) is not affected. Runs after it: npm run build.
import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  publicDir: false, // the first build already copied it
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    assetsDir: 'assets/tvtest',
    target: ['chrome61', 'safari11'],
    cssTarget: ['chrome61', 'safari11'],
    chunkSizeWarningLimit: 1500,
    rollupOptions: { input: { test: resolve(import.meta.dirname, 'test.html') } },
  },
});
