import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      input: {
        checker: resolve(import.meta.dirname, 'index.html'),
        brandschutz: resolve(import.meta.dirname, 'brandschutz.html'),
      },
    },
  },
});
