import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        tv: resolve(import.meta.dirname, 'index.html'),
        controller: resolve(import.meta.dirname, 'controller.html'),
        admin: resolve(import.meta.dirname, 'admin/index.html'),
        results: resolve(import.meta.dirname, 'results.html'),
      },
    },
  },
});
