import { defineConfig } from 'vite';
import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { realtimePlugin } from './server/vite-plugin-realtime.js';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
// `letter.json` lives at the project root (see README) but is fetched at runtime,
// so a production build has to copy it next to index.html.
const copyRootLetter = () => ({
  name: 'copy-root-letter',
  apply: 'build',
  closeBundle() {
    const from = resolve(projectRoot, 'letter.json');
    if (existsSync(from)) copyFileSync(from, resolve(projectRoot, 'dist', 'letter.json'));
  },
});

export default defineConfig({
  base: './',
  publicDir: 'public',
  plugins: [realtimePlugin(), copyRootLetter()],
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 850,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three', 'three/addons/loaders/GLTFLoader.js'],
        },
      },
    },
  },
});
