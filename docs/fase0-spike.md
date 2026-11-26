# Fase 0: verificação do Giac e spike

Data: 2026-11-26. Máquina: macOS 27.0.1, Apple Silicon (arm64).

## 1. Disponibilidade e licença

| Item | Situação | Licença |
|---|---|---|
| **giacjs** (`giacjs.tar.gz`, site oficial do B. Parisse) | Disponível, atualizado em 22/out/2025. Pacote `giacjs` 1.6.0, contém **Giac 1.9.0** em `giacwasm.js` (WASM embutido em base64, 19 MB) e `giac.js` (asm.js, 20 MB). Exporta `caseval(string) → string`. | GPL-3.0-or-later |
| npm `giac` | Addon nativo para Node (node-gyp), última versão em 2022. **Não serve** (não é WASM). | GPL-3.0+ |
| Fonte `giac_stable.tgz` | Disponível, 13/out/2026, 144 MB. Versão mais nova que a do giacjs. | GPL-3.0 (dupla licença comercial sob consulta) |
| Xcas nativo para macOS (`xcas_mac.dmg.gz`) | Disponível, 13/out/2026, 156 MB, marcado como "em testes" para macOS 14+, pacote não assinado. Arquitetura (arm64 ou universal) **não verificada**: não baixei os 156 MB porque o WASM resolve. | GPL-3.0 |
| Homebrew | Não há fórmula `giac`. | — |

**Consequência da GPL**: para uso pessoal não há restrição. Se o app for distribuído, ele
precisa ser GPL-3.0-or-later (ou compatível) e o código-fonte tem de acompanhar. Proposta:
licenciar o projeto como GPL-3.0-or-later desde já.

**Risco**: a URL do giacjs não tem versão (o arquivo é substituído no servidor). Mitigação:
o script de setup confere o SHA-256 (`822d86fb…e9f7`) e guarda o tarball em `vendor/`.
Se o checksum mudar, decidimos conscientemente se atualizamos.

## 2. Spike

### Em Node (para o executor headless da Fase 3)

`giacwasm.js` roda em Node 22 carregado via `vm.runInThisContext` (precisa definir
`require`, `__dirname`, `__filename` globais). Carga: **~185 ms**, RSS ~240 MB.

### No Tauri 2 (`spikes/tauri-giac/`)

- O wasm foi separado do base64: `giac.js` de cola cai de 19 MB para **327 KB** + `giac.wasm`
  de **14 MB**, carregado com `WebAssembly.instantiateStreaming` a partir de `tauri://`.
- O Giac roda num **Web Worker clássico** (`importScripts`), fora da thread de UI.
- `.app` release: **8,7 MiB** (o Tauri comprime os assets).
- **Giac pronto em 83 ms** dentro do worker (86 ms desde o início da página).
- Memória com a janela aberta: processo do app ~134 MB RSS, WebContent ~167 MB RSS.

| Entrada (maple_mode=1) | Saída texto | LaTeX (`latex(ans())`) | Tempo |
|---|---|---|---|
| `diff(sin(x)^2,x);` | `2*cos(x)*sin(x)` | `2 \cos\left(x\right) \sin\left(x\right)` | <1 ms |
| `int(1/(1+x^2),x);` | `atan(x)` | `\mathrm{atan}\left(x\right)` | 2 ms |
| `solve(x^2-2=0,x);` | `-sqrt(2),sqrt(2)` | `-\sqrt{2},\sqrt{2}` | 2 ms |

Captura de tela: `spikes/spike-screenshot.png`.

## 3. Diferenças em relação ao Maple já encontradas

Viram itens da camada de compatibilidade (Fase 2):

| Maple | Giac em maple_mode | O que fazer |
|---|---|---|
| `%`, `%%`, `%%%` | `ditto` não é reconhecido | Implementar na camada de compat com histórico próprio (não usar `ans()` do Giac, que inclui as chamadas internas de `latex(...)`). |
| `arctan(x)` na saída | `atan(x)` / `\mathrm{atan}` | Pós-processar nomes na saída (atan→arctan, etc.). |
| `Error, ...` | Erro de sintaxe vira `undef` e a mensagem sai no stdout (`syntax error line 1 col 3 at ;`) | Capturar o stdout e traduzir para o formato do Maple. |
| `1/0` → `Error, numeric exception: division by zero` | `infinity` | Shim/detecção. |
| `with(linalg)` lista as funções | Fica sem avaliar | Shim: imprimir a lista de funções do pacote. |
| `matrix([[1,2],[3,4]])` | `matrix[[1,2],[3,4]]` | Renderizar como matriz 2D. |
| `a:=3:` | Retorna `"Done"` | Suprimir pelo `:` (já feito no front). |

## 4. Armadilhas técnicas

- `giac.js` declara muitas globais (`out`, `err`, `Module`…). Num worker clássico, o nosso
  código precisa ficar numa IIFE (`let out` deu `SyntaxError: duplicate variable`).
- `performance.now()` no worker tem resolução grosseira (aparece 0 ms / 2 ms).
- O Emscripten imprime `WARNING: using emscripten GL emulation`; é inofensivo.
- Reiniciar o kernel = `worker.terminate()` + novo worker (~85 ms). O mesmo mecanismo serve
  para **interromper** um cálculo longo, que o WASM não permite cancelar de outro jeito.
