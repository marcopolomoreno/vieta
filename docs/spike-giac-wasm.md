# Spike: Giac stable compilado para WASM (2026-11-27)

**Adotado** em 2026-11-27 com exceções exnref (decisão D2). Scripts de produção em
`scripts/giac-wasm/`, chamados por `scripts/setup-giac.sh`.

Objetivo: trocar o giacjs 1.9.0 oficial por um build próprio, com captura de exceções C++ e
memória que cresce, mantendo a interface `caseval` (`src/kernel/worker.ts`,
`tests/helpers/giac-node.ts`). O motor **não** foi trocado: a decisão D2 só muda com aprovação.

## 1. Não há build oficial mais novo

- O `xcasjs/giacwasm.js` publicado no site do Parisse tem o mesmo SHA-256 do que usamos
  (`a39869bb…`, giac 1.9.0). Não existe WASM oficial do stable de 2026.
- O código-fonte `giac/giac_stable.tgz` (13/10/2026, 150,8 MB) é o **Giac 2.1.0**. Ele não traz
  receita de build para Emscripten. O giacjs do autor é compilado com `-DEMCC`; `EMCC2` é a GUI
  FLTK do Xcas na web.

## 2. Build próprio (hoje `scripts/giac-wasm/`)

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

## 3. Números (Node 22, `scripts/giac-wasm/bench.mts` e `run-cases.sh`)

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

## 6. Medição no app (2026-11-27, depois da spike)

Mesmo `Calc.app` (código do main de hoje), trocando só `public/giac`. Cada app abre, mede a
carga do kernel (`bootMs` do worker) e roda seis comandos na primeira vez (int/diff, `expand`
de `(x+y+z)^30`, `factor(x^60-1)`, `evalf(Pi,2000)`, `dsolve` de 2ª ordem, `plot`). Memória =
`footprint` do processo WebContent (onde rodam a página e o worker). Médias de 3 a 5 aberturas.

| Giac | `.wasm` | Carga | WebContent | App inteiro | `expand` | `dsolve` | Exceção C++ |
|---|---:|---:|---:|---:|---:|---:|---|
| 1.9 (giacjs) | 14,0 MB | ~105 ms | ~170 MB | ~290 MB | 23 ms | 6 ms | **aborta** o kernel |
| 2.1, exceções WASM legadas (spike) | 18,7 MB | ~95 ms | **~350–410 MB** | ~480 MB | 35–45 ms | 12 ms | capturada |
| 2.1, idem, memória fixa 256 MB | 18,7 MB | ~99 ms | ~400 MB | — | 40 ms | 11 ms | capturada |
| 2.1 sem exceções | 17,2 MB | ~85 ms | ~155 MB | ~280 MB | 22 ms | 7 ms | aborta |
| 2.1, exceções emuladas em JS (`-fexceptions`) | 27,4 MB | ~115 ms | ~215 MB | ~345 MB | 57 ms | 10 ms | capturada |
| **2.1, exceções WASM exnref** (`-fwasm-exceptions -sWASM_LEGACY_EXCEPTIONS=0`) | 20,1 MB | ~100 ms | ~218 MB | ~345 MB | 27–35 ms | 10 ms | capturada |

- O custo de memória e velocidade no WebKit vem das **exceções**, não do Giac 2.1 nem da
  memória que cresce (sem exceções o 2.1 fica igual ou melhor que o 1.9). As exceções WASM
  legadas são o pior formato no JavaScriptCore; em Node (V8) isso não aparecia.
- exnref é o melhor meio-termo: +50 MB na página, comandos simples na mesma faixa de ms.
  O app inteiro fica perto do teto de 350 MB do projeto (1.9: ~290 MB).
- exnref exige WebKit recente (funciona no macOS deste Mac) e, no Node 22 dos testes, a
  opção `--experimental-wasm-exnref`: `npx vitest run --execArgv=--experimental-wasm-exnref`.
- Com exnref: 350/350 testes; `linsolve([seq(add((i+j)^2*x[j],j=1..8)=i,i=1..8)],[seq(x[j],j=1..8)])`,
  que **derruba o 1.9**, responde (solução com parâmetros); `int(exp(-x^2)*sin(x)^x,x=0..infinity)`
  volta sem avaliar. Corpus (build legado) com os mesmos desfechos do 1.9; o texto difere em 3
  worksheets só na ordem dos termos de somas (efeito do `regroup`).
- Builds em `~/spike-giac/out-{weh,fixed,noeh,jseh,exnref}`; as variantes recompilam o
  `libgiac.a` com outro `EH` (~1 min) e religam (~12 s).

## 7. Depois da adoção (2026-11-27): patches, `-Oz` e recursão

Itens 2 e 3 dos próximos passos abaixo, e a recursão da seção 5.

**`caseval` avaliando por completo.** O patch está em `build-giac.sh`: `iprotecteval(g,1,&C)`
vira `iprotecteval(g,eval_level(&C),&C)`, nível 25. O `Engine.init` testa o Giac carregado e só
embrulha em `eval(...)` quando ele avalia um nível (giacjs 1.9, `--giacjs`). Efeito no corpus
(350 instruções): nenhum desfecho mudou e o texto mudou em três worksheets.
- `fig4_analitico.mws`: corrigido um erro. O laço `for k … A[k+K+1,2] := value(abs(sigma))`
  com `fr` mudando a cada volta saía com a mesma linha 401 vezes. O `eval` em volta do laço
  congelava o `sigma`. Agora sai |σ(fr)| certo (0,02852; 0,02867; …).
- `dois-niveis-fwm.mw`: somas de floats se juntam, como no Maple
  (`-delta+7.5-7.5` → `-delta`, `delta-7.5+15.0` → `delta+7.5`).
- `pptx-…cws`: um `diff` sai em outra forma, mais curta.
- Sem a segunda passada do `eval`, quocientes aninhados ficavam `6*1/10*Pi/sqrt(3)`. O
  `calc_simp` passou a fazer `regroup(eval(...))` (sai `3/5*Pi/sqrt(3)`, como antes).

**Otimização.** Build completo com cada opção. O tempo é a mediana de 5 execuções pelo `Engine`,
em Node (`scripts/giac-wasm/speed.mts`), com a mediana de 3 rodadas.

| | `-O2` | `-O3` | `-Os` | **`-Oz`** |
|---|---:|---:|---:|---:|
| `giac.wasm` | 20,2 MB | 19,7 MB | 12,0 MB | **9,9 MB** |
| carga (Node) | 58 ms | 59 ms | 49 ms | 42 ms |
| `expand((x+y+z)^30)` | 15,2 ms | 20,2 ms | 14,6 ms | 15,5 ms |
| `det` de Hilbert 40×40 | 10,1 ms | 10,0 ms | 10,5 ms | 8,1 ms |
| laço de 20 000 somas | 4,8 ms | 3,9 ms | 4,0 ms | 4,6 ms |
| int/diff, factor, evalf(Pi,2000), dsolve, plot | ≤ 1,1 ms | igual | igual | igual |

`wasm-opt -Oz` aplicado depois sobre o `-O2` só tira 3% (19,6 MB); o ganho vem de compilar o Giac
com `-Oz`. No app (`Calc.app` deste branch, `footprint` 5 s depois de abrir, 3 aberturas):

| | `-O2` | `-Oz` |
|---|---:|---:|
| WebContent | ~156 MB | **~124 MB** |
| processo do app | ~54 MB | ~45 MB |
| `Calc.app` | 9,1 MiB | 7,8 MiB |

Com `-Oz`, testes, corpus e o texto das saídas das 11 worksheets ficam iguais aos do `-O2`.
Agora `-Oz` é o padrão do `build-giac.sh`. Não medi a velocidade dos comandos no WebKit, só em
Node.

**Recursão.**
- **Antes:** passando de `MAX_RECURSION_LEVEL` (100), o Giac trocava para o `nr_eval`, nos três
  builds (1.9, 2.1 e 2.1 com patch). Resultado:
  - `h(500)` com `h := proc(n) if n=0 then 0 else 1+h(n-1) fi end` saía `matrix[matrix[…`;
  - a recursão infinita (`g := proc(n) g(n+1) end`) rodava para sempre.
- **Patch:** o `nr_eval` virou erro, com a mensagem do Maple: "too many levels of recursion".
  A recursão infinita para em 1 ms e o kernel continua vivo.
- **Por que não subir o limite (pelo `cas_setup`):** a pilha nativa do motor JS acaba antes.
  No Node, `f(250)` passa, mas um `proc` com local e `sin` já dá `RangeError` em 250 níveis. O
  `RangeError` deixa o Giac inconsistente; o worker trata como queda e sobe outro.
- **Limite de tempo:** o Giac tem `timeout`/`ckevery` por `caseval` (desligado de fábrica). Ele
  interrompe, mas deixa o mesmo `RangeError` ao desempilhar. E o Maple não tem limite de tempo.
  Fica com o interromper (D4).

**Também:** só "Too many )" e "Too many ]" contam como parêntese sobrando. Antes, qualquer
"Too many …" do log virava erro de sintaxe com `` `)` ``.

## 8. Nome liberado na tabela de variáveis (2026-11-29)

**Sintoma.** Depois de um `dsolve` de sistema, o `VARS()` mostrava um nome vazio ou com bytes
soltos, que o `restart` não tirava. Em seguida, conforme o que ocupasse aquela memória, uma
variável ou um auxiliar deixava de ser encontrado (`assign(u(t)=…)` sem efeito).

**Causa.** `ilaplace2` (`signalprocessing.cc`) criava o nome `" n"` numa variável local e fazia
`assume(n, integer)` antes de saber se havia soma periódica. O `sto` guarda o ponteiro do nome
na tabela, e o nome era apagado ao sair da função. O `desolve` de sistemas chama o `ilaplace`.

**Patch** (em `build-giac.sh`): `n` e `k` passam a ser `static`, e o `assume` só é feito quando
há soma periódica. Com ele, testes e corpus dão as mesmas saídas. Teste de regressão em
`tests/unit/engine.test.ts`.

## 9. `x(a)` e `t(a)` calculados como a identidade (2026-11-30)

**Sintoma.** Com `x` e `t` sem valor, `x(0)` dava `0`, `x(t+h)` dava `h+t` e `x(t+1)-x(t)` dava
`-x(t)+t+1`, sem aviso. `ic := x(0)=2` guardava `0=2`, e `taylor(x(t), t=0, 3)` perdia o termo
`x(0)`.

**Causa.** No `gen::operator()` (`gen.cc`), um nome sem valor aplicado a um argumento devolve a
própria aplicação, menos `x` e `t`, que devolvem o argumento (no modo xcas, para tratar uma
expressão como função). O `x(t)` escapava porque o argumento é um nome não avaliado.

**Patch.** Em `build-giac.sh`, o desvio só vale fora do modo Maple. Nos testes, no corpus e no
apêndice da tese, nada mais mudou. Fica como veio o caso vizinho, de uma expressão numa variável
só (`P := x^3+1: P(2)` dá `9`, com um aviso).

## Recomendação

Atualizada depois da seção 6: adotar o build próprio **com exceções exnref** (mudar a D2,
**com aprovação do usuário**), não o das exceções legadas, que dobra a memória no WebKit.
Texto original da spike:
- acaba com os aborts por exceção e com o teto de 256 MB;
- é o Giac 2.1.0;
- carrega mais rápido em Node e começa com menos heap;
- não muda nada nos testes nem no corpus.

Custos:
- +4,7 MB de `.wasm`;
- ~3 min de build com dependências (o binário não vai para o git: o `setup-giac.sh` passaria a
  baixar um artefato nosso ou a compilar);
- manter os patches pequenos e os stubs.

Próximos passos, se aprovado:
1. ✅ medir no app (seção 6);
2. ✅ tentar `-Os` e `wasm-opt`: `-Oz` adotado (seção 7);
3. ✅ pôr o patch do `eval_level` no script e simplificar o `engine.ts` (seção 7);
4. publicar o artefato com SHA-256 no `setup-giac.sh` (hoje cada máquina compila, ~5 min).
