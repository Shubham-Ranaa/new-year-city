import { defineConfig } from 'vite';
import { realtimePlugin } from './server/vite-plugin-realtime.js';

export default defineConfig({
  base: './',
  publicDir: 'public',
  plugins: [realtimePlugin()],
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
