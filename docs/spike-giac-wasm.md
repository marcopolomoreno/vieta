# Spike: Giac stable compilado para WASM (2026-11-27)

Objetivo: trocar o giacjs 1.9.0 oficial por um build próprio, com captura de exceções C++ e
memória que cresce, mantendo a interface `caseval` (`src/kernel/worker.ts`,
`tests/helpers/giac-node.ts`). O motor **não** foi trocado: a decisão D2 só muda com aprovação.

## 1. Não há build oficial mais novo

- O `xcasjs/giacwasm.js` publicado no site do Parisse tem o mesmo SHA-256 do que usamos
  (`a39869bb…`, giac 1.9.0). Não existe WASM oficial do stable de 2026.
- O código-fonte `giac/giac_stable.tgz` (13/10/2026, 150,8 MB) é o **Giac 2.1.0**. Ele não traz
  receita de build para Emscripten. O giacjs do autor é compilado com `-DEMCC`; `EMCC2` é a GUI
  FLTK do Xcas na web.

## 2. Build próprio (`spikes/giac-wasm/`)

- `build-deps.sh`: GMP 6.3.0 e MPFR 4.2.2 estáticos, sem assembly (SHA-256 conferidos). 1 min 48 s.
- `build-giac.sh`: `emconfigure` com todos os opcionais desligados (sem NTL, PARI, GSL, FLTK,
  MicroPython, QuickJS), `-O2 -fwasm-exceptions`. Depois o link com a mesma interface do giacjs:
  script clássico com `Module` global, `cwrap('caseval')`, `HEAP8`,
  `ALLOW_MEMORY_GROWTH` (32 MB → até 2 GB) e pilha de 5 MB. Build limpo: **1 min 07 s** (10 núcleos).
  Emscripten 7.0.1 (emsdk, precisa de Python ≥ 3.10; usei o 3.14 do Homebrew).
- `stubs.cc`: `gettext`, `giac_gen_renderer` e `sigsuspend` vêm do `opengl.cc` (render WebGL do
  Xcas), que não usamos. Sem eles o módulo aborta no init.
- Armadilhas encontradas:
  - `src/config.h` vem no tarball e tem precedência sobre o `config.h` gerado. Os dois precisam
    de `HAVE_LIBPTHREAD` desligado; senão o `caseval` usa o ramo de threads, o `pthread_create`
    falha e o histórico fica vazio (`ans()` = `undef`).
  - `graphe.cc` precisa de `#include <iterator>` com a libc++ nova.
  - `mkjs` vem como binário Linux: recompilar no host.
  - As datas mudam ao extrair, então é preciso passar `AUTOCONF=:` (e afins) ao `make`.
- Exceções: o build usa as exceções WASM "legadas" (`WASM_LEGACY_EXCEPTIONS=true`, padrão),
  aceitas desde o Safari 15.2 e o Node 17.
- Licenças: Giac GPL-3.0-or-later; GMP LGPL-3/GPL-2; MPFR LGPL-3.0-or-later; runtime do
  Emscripten MIT/UIUC. Tudo compatível com a D10 (GPL-3.0-or-later).

## 3. Números (Node 22, `spikes/giac-wasm/bench.mts` e `run-cases.sh`)

| | giacjs 1.9.0 | build próprio 2.1.0 |
|---|---:|---:|
| `giac.wasm` | 14.016.856 B (13,4 MiB) | 18.678.100 B (17,8 MiB) |
| `giac.js` (glue) | 327 KB | 69 KB |
| Carga em Node (até `onRuntimeInitialized`) | 45 ms | 28 ms |
| Heap WASM depois da carga | 256 MB fixos | 32 MB (cresce) |
| RSS do processo depois da carga | 138 MB | 163 MB |
| `int(exp(-x^2)*sin(x)^x,x=0..infinity)` | **abort** ("Exception catching is disabled") | volta sem avaliar, sem queda |
| Recursão `f(1000)` | `RangeError: Maximum call stack` (JS) | responde |
| 3 listas de 8 milhões | **abort** OOM em 303 MB | ok, heap de 419 MB |
| Recursão infinita `g:=proc(n) g(n+1) end` | trava (> 3 min) | trava (> 3 min) |
| `npm test` (286 testes, Giac real) | 286 ✓ | 286 ✓ |
| `npm run corpus` (350 instruções) | 95,4% ok, 0 quedas | igual; mesmos desfechos instrução a instrução |
| Saída de `run-sheet` em 11 worksheets do corpus | — | texto idêntico |

Os testes e o corpus rodam com o build novo por meio de `CALC_GIAC_DIR=<dir> npm test` (variável
nova em `tests/helpers/giac-node.ts`; sem ela, continua `public/giac`).

## 4. `caseval` e `odesolve`

- O `caseval` do 2.1.0 continua avaliando **um nível** (`a:=b+1; b:=5; a` → `b+1`). A causa está
  em `gen.cc`: `iprotecteval(g,1,&C)`. Com build próprio, trocar `1` por `eval_level(&C)` resolve
  na origem (`a` → 6, `c:=d^2: d:=e+1: e:=2: c` → 9) e os 286 testes continuam passando. O
  `eval(...)` do `engine.ts` poderia sair depois. O patch foi testado, mas não está no script.
- Sistemas de EDO são iguais nos dois builds:
  - simbólico na forma do Maple (`dsolve({x'=y, y'=-x}, {x(t),y(t)})`): `[]` nos dois;
  - na forma matricial do Giac, funciona nos dois:
    `desolve([diff(y(t),t)=[[0,1],[-1,0]]*y(t), y(0)=[1,0]], t, y)` → `[[cos(t),-sin(t)]]`;
  - numérico (`odesolve([y,-x], t=0..1, [x,y], [1,0])`): funciona nos dois.

  Portanto, sistemas são trabalho de shim (converter para a forma matricial), não de motor.

## 5. Não medido

- Carga no app (WebKit do Tauri; hoje ~85 ms) e no worker do navegador. O glue é o mesmo tipo de
  script, mas falta confirmar no app.
- Variante com `-fexceptions` (exceções emuladas em JS), e `-Os`/`-O3`/`wasm-opt` para reduzir os
  +4,7 MB.
- Recursão infinita continua travando o worker. O caminho é o interromper que já existe (D4:
  `terminate` + novo worker).

## Recomendação

Vale adotar o build próprio (mudar a D2, **com aprovação do usuário**):
- acaba com os aborts por exceção e com o teto de 256 MB;
- é o Giac 2.1.0;
- carrega mais rápido em Node e começa com menos heap;
- não muda nada nos testes nem no corpus.

Custos:
- +4,7 MB de `.wasm`;
- ~3 min de build com dependências (o binário não vai para o git: o `setup-giac.sh` passaria a
  baixar um artefato nosso ou a compilar);
- manter três patches pequenos e os stubs.

Próximos passos, se aprovado:
1. medir no app;
2. tentar `-Os` e `wasm-opt`;
3. pôr o patch do `eval_level` no script e simplificar o `engine.ts`;
4. publicar o artefato com SHA-256 no `setup-giac.sh`.
