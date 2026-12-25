import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Write sw.js next to the build, listing the files the game needs to open without a connection. */
function offline(): Plugin {
  const icons = ['/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/apple-touch-icon.png'];
  return {
    name: 'bonsai-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const files = Object.keys(bundle)
        .filter((f) => f.startsWith('assets/') && !f.endsWith('.map'))
        // Fonts for other scripts are fetched (and then kept) only if a tree's name needs them.
        .filter((f) => !f.endsWith('.woff2') || /-latin-wght-|fraunces-latin-ext/.test(f))
        .map((f) => `/${f}`);
      const list = ['/', ...files.sort(), ...icons];
      const html = readFileSync('index.html', 'utf8');
      const build = createHash('sha256').update(list.join() + html).digest('hex').slice(0, 10);
      const source = readFileSync('src/pwa/sw.js', 'utf8').replace('__BUILD__', build).replace('__FILES__', JSON.stringify(list));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  plugins: [react(), offline()],
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // Keep the 3D engine in its own long-lived cached chunk.
        manualChunks: (id) => (id.includes('node_modules/three') ? 'three' : id.includes('node_modules') ? 'vendor' : undefined),
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
