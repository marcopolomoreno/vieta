/// <reference types="vitest/config" />
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

/** Muda quando o motor muda: entra na URL do .wasm para o cache do navegador não servir o velho. */
const giacVersion = existsSync('public/giac/giac.wasm')
  ? createHash('sha256').update(readFileSync('public/giac/giac.wasm')).digest('hex').slice(0, 10)
  : 'dev';

// https://v2.tauri.app/start/frontend/vite/
export default defineConfig(({ mode }) => ({
  clearScreen: false,
  // --mode web (npm run build:web): caminhos relativos, para o site poder ficar em qualquer pasta
  base: mode === 'web' ? './' : '/',
  define: { __GIAC_VERSION__: JSON.stringify(giacVersion) },
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  worker: { format: 'es' },
  // o three.js (~500 kB) fica num pedaço próprio, carregado só no primeiro gráfico 3D
  build: { target: 'safari16', sourcemap: false, chunkSizeWarningLimit: 600 },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 20000 },
}));
