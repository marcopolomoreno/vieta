// Separa o binário WASM embutido (base64) em giacwasm.js num arquivo .wasm próprio,
// para carregar com WebAssembly.instantiateStreaming (mais rápido, menos memória).
import { readFileSync, writeFileSync } from 'node:fs';
const [src, outJs, outWasm, wasmUrl] = process.argv.slice(2);
const js = readFileSync(src, 'utf8');
const re = /wasmBinaryFile="data:application\/octet-stream;base64,([A-Za-z0-9+/=]+)"/;
const m = js.match(re);
if (!m) throw new Error('base64 wasm não encontrado');
writeFileSync(outWasm, Buffer.from(m[1], 'base64'));
writeFileSync(outJs, js.replace(re, `wasmBinaryFile=${JSON.stringify(wasmUrl)}`));
console.log(`js ${js.length} -> ${js.length - m[1].length} bytes; wasm ${Buffer.from(m[1], 'base64').length} bytes`);
