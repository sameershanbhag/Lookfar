import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds Lookfar's renderer pages into dist/renderer. Pages are loaded from disk (file://),
// so asset paths are relative.
const root = resolve(__dirname, 'src/renderer');

export default defineConfig({
  root,
  base: './',
  build: {
    outDir: resolve(__dirname, 'dist/renderer'),
    emptyOutDir: true,
    target: 'chrome140',
    rollupOptions: {
      input: {
        nudge: resolve(root, 'nudge.html'),
        overlay: resolve(root, 'overlay.html'),
        settings: resolve(root, 'settings.html'),
        stats: resolve(root, 'stats.html'),
      },
    },
  },
});
