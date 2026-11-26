# Spike da Fase 0: Giac (WASM) dentro do Tauri 2

Prova de que o Giac em `maple_mode` roda num Web Worker do webview do Tauri, com saída
em LaTeX renderizada pelo KaTeX. Resultados em [../../docs/fase0-spike.md](../../docs/fase0-spike.md).

```bash
./scripts/setup-giac.sh        # baixa giacjs, confere SHA-256, separa o .wasm
npm install
npx tauri build --bundles app  # ou: npx tauri dev
```

Arquivos que importam: `public/giac-worker.js` (carrega o Giac), `src/main.ts` (mini-worksheet),
`scripts/extract-wasm.mjs` (tira o wasm do base64 embutido para usar instantiateStreaming).
