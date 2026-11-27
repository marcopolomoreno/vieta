/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  worker: { format: 'es' },
  // o three.js (~500 kB) fica num pedaço próprio, carregado só no primeiro gráfico 3D
  build: { target: 'safari16', sourcemap: false, chunkSizeWarningLimit: 600 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
});
