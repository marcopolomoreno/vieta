/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  worker: { format: 'es' },
  build: { target: 'safari16', sourcemap: false },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
});
