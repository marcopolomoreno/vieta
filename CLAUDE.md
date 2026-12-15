# Vieta

App desktop para macOS (Apple Silicon) que reproduz a experiência de worksheet do Maple 6
clássico: leve, rápido, offline, aceitando os comandos do Maple. O motor simbólico é o Giac
(do Xcas) em modo de compatibilidade Maple.

**Marca**: nunca usar o nome, o logo, os ícones nem a identidade visual do Maple (marca
registrada da Maplesoft) em código visível ao usuário, interface, ícone, nome do bundle ou
documentação de usuário. Falar em "comandos no estilo Maple" ou "compatível com worksheets
.mws" é aceitável. O nome da pasta do projeto (`maple/`) é só local.

**Nome**: Vieta (de François Viète, que pôs letras no lugar das incógnitas). Até 2026-11-27 o
app se chamava Calc; ficaram com o nome antigo só coisas internas que o usuário não vê: o prefixo
`calc_` dos auxiliares em Giac, `CALC_GIAC_DIR` e o cache `~/.cache/calc-giac`. As worksheets
salvam em `.vws` (Vieta WorkSheet, desde 2026-12-01); o `.cws` antigo (Calc WorkSheet) ainda abre e
`"calc-worksheet"` também, e o módulo `formats/cws.ts` manteve o nome.

## Estado

- Fase 0 concluída (ver `docs/fase0-spike.md`).
- Fase 1 (worksheet) concluída em 2026-11-26.
- Fase 2 (.mws e relatório do corpus) concluída em 2026-11-26.
- Fase 3 (compatibilidade) em andamento desde 2026-11-27: base, prioridades 1 e 2 feitas
  (ver `docs/ROADMAP.md`). Corpus do usuário em `tests/corpus/` (fora do git): 95% das
  instruções executam, nenhuma queda do kernel. Também: abrir `.mw` e aceitar instrução sem `;`.
- Fase 4 (gráficos) em andamento desde 2026-11-27: plot, plot3d, display, animate, odeplot,
  implicitplot, fieldplot, DEplot e afins; contourplot3d, tubeplot e implicitplot3d; `shading` e
  `lightmodel`; `dsolve(..., numeric)`, também com `events`. Código em `src/plot/` (amostragem
  no worker, expressões compiladas para JS, geometria em `geometry.ts`) e
  `render/plot2d.ts`/`plot3d.ts`.
  `.app` e `.dmg` gerados por `npx tauri build --bundles app,dmg`.
- Windows e Microsoft Store em andamento desde 2026-12-13 (branch `windows-store`; ver
  `docs/ROADMAP.md`). O app compila e roda no Windows 11; o pacote de teste sai por `scripts/msix.ps1`.
  No Windows os menus são uma barra da página (`ui/menubar.ts`), com Sair no Arquivo e o Sobre na
  Ajuda (`about.ts`); o menu nativo ficou só para o macOS. Não conferido no macOS desde então.
  Licenças: `LICENSE`, `THIRD-PARTY-NOTICES.md` e `licenses/` (vão no pacote); ao mudar uma
  dependência, `node scripts/third-party.mjs`. A ficha da Store está em `docs/loja-microsoft.md`.
- Linux e Snap Store em andamento desde 2026-12-14 (ver `docs/linux.md`): o app roda no Linux Mint
  21.3, o snap sai por `scripts/snap.sh` (já na Snap Store) e o `.deb` e o AppImage por `npx tauri build`;
  Flathub ficou para depois.
- `spikes/tauri-giac/` é descartável: serve de referência, não de base de código.

## Decisões

| # | Decisão | Por quê | Alternativa guardada |
|---|---|---|---|
| D1 | **Tauri 2** + TypeScript/Vite, sem framework de UI | `.app` de ~9 MB, abre rápido, WebKit do sistema | — |
| D2 | **Giac 2.1.0 em WASM, compilado por nós** (`scripts/giac-wasm/`: Emscripten 7.0.1, GMP/MPFR, exceções WASM **exnref**, memória que cresce de 32 MB a 2 GB, `-Oz`, patches no `caseval`, na recursão, no `ilaplace`, em `x(a)`/`t(a)`, nas sequências em argumentos e no `..` e no `#` dentro de textos) num **Web Worker**. Adotado em 2026-11-27 no lugar do giacjs 1.9.0 oficial | Erros internos do Giac viram mensagem em vez de derrubar o kernel (o 1.9 abortava em `linsolve` comum), sem teto de 256 MB, Giac atual. `.wasm` de 9,9 MB; no app, WebContent ~124 MB depois da carga. Exceções legadas dobravam a memória no WebKit; as emuladas em JS são 2,5x mais lentas (`docs/spike-giac-wasm.md`) | giacjs 1.9.0 (`setup-giac.sh --giacjs`); sidecar nativo |
| D3 | `.wasm` separado do JS e carregado por streaming (o build próprio já sai assim; `scripts/extract-wasm.mjs` só para o giacjs 1.9) | Cola de ~70 KB; menos memória e parse | — |
| D4 | Reiniciar e interromper = `worker.terminate()` + novo worker | WASM não tem cancelamento; o restart sai barato | — |
| D5 | **KaTeX**, com LaTeX gerado por um **impressor 2D próprio** (`render/giac-parse.ts` + `render/maple-latex.ts`) a partir da saída linear do Giac (`string(ans())`) | KaTeX é síncrono e pequeno. O `latex()` do Giac 1.9 gera LaTeX inválido em casos comuns (`sin(x)^2`, conjuntos) e não segue o Maple 6 (arctan, e^x, floats `.333`, `O(x^n)`). Se o impressor não entender algo, a saída vira texto (`kind: 'code'`) | `latex()` do Giac; MathML do Giac |
| D6 | Camada de compatibilidade **em TypeScript**, no worker: pré-processa a entrada Maple e pós-processa a saída do Giac | Uma tabela de shims fácil de estender e testável em Node | Shims escritos em linguagem Giac carregados no boot (dá para misturar) |
| D7 | Histórico de `%`/`%%`/`%%%` mantido pela camada de compat | `ditto` não existe e `ans()` do Giac é poluído pelas chamadas internas | — |
| D8 | Formato próprio `.vws` (antes `.cws`) = **JSON versionado** (`{"format":"vieta-worksheet","version":1,...}`; lê também `calc-worksheet`: árvore de seções/grupos/texto/entradas, saídas em cache opcionais; gráfico redimensionado leva `size` opcional, aprovado em 2026-11-29; gráfico 3D leva sombreamento, luzes e malha de triângulos opcionais, aprovado em 2026-11-30; superfície leva `hue`, um matiz por vértice (cor como função), opcional, aprovado em 2026-12-02) | Texto, fácil de diff e de migrar; aprovado | — |
| D9 | Gráficos: **desenho próprio em Canvas 2D** (plot, implicitplot, display, animate) + **three.js só para 3D** (plot3d), carregado por `import()` dinâmico. O Giac faz a amostragem; o front só desenha | O mais leve e o único jeito de reproduzir o visual dos gráficos do Maple 6 (eixos, cores, estilos `patch`/`wireframe`). Escolhido pelo agente a pedido do usuário; entra na Fase 4 | Plotly (pesado, cara de dashboard); JSXGraph (2D) |
| D10 | Licença do projeto: **GPL-3.0-or-later** | Exigência da GPL do Giac se o app for distribuído | — |
| D11 | **Abas na janela, um kernel por aba** (`app.ts` + `sheet.ts`). O kernel sobe na primeira execução da aba (o da primeira aba, já no boot); o `.wasm` compilado pelo primeiro worker é passado aos outros e aos restarts | Worksheets isoladas (variáveis, restart e interromper só valem para a aba). Medido no app: kernel de uma aba nova em ~20 ms (o primeiro, 73 ms) e WebContent em ~125–140 MB com três kernels, o mesmo de uma aba | Kernel compartilhado, como no Maple 6 |

Mudar D2, D5, D8 ou D9 é decisão grande: **perguntar antes**.

## Arquitetura

```
┌───────────── WebView (UI thread) ─────────────┐      ┌──── Web Worker ─────────────┐
│ worksheet/  modelo (árvore) + view DOM + teclas│ RPC  │ kernel/worker.ts            │
│ render/     KaTeX; plot (lazy)                 │◄────►│ compat/ pré → Giac → pós    │
│ kernel/client.ts  fila, restart, interrupt     │      │ giac.js + giac.wasm         │
└───────────────┬────────────────────────────────┘      └─────────────────────────────┘
                │ invoke (só I/O)
┌───────────────▼────────────┐
│ src-tauri (Rust, fino):     │   Node (scripts/run-corpus.ts) reutiliza compat/ +
│ abrir/salvar, menus,        │   formats/mws + Giac WASM para o relatório headless
│ arquivos recentes           │
└─────────────────────────────┘
```

Estrutura (✓ = existe; o resto é planejado):

```
src/
  main.ts ✓  app.ts ✓ (abas)  sheet.ts ✓ (worksheet de uma aba)  tabs.ts ✓ (lista de abas, sem DOM)
  menu.ts ✓  platform.ts ✓ (ponte Tauri)  styles.css ✓
  keys.ts ✓ (⌘ ou Ctrl)  paths.ts ✓ (caminhos com / e \)  about.ts ✓ (janelas da Ajuda)
  ui/          menubar.ts ✓ (barra de menus no Windows), dialog.ts ✓
  worksheet/   model.ts ✓, view.ts ✓
  kernel/      engine.ts ✓ (roda em worker e em Node), worker.ts ✓, client.ts ✓, protocol.ts ✓
  compat/      split.ts ✓ (separa instruções), calls.ts ✓ (funções chamadas, comando principal),
               tokens.ts ✓, preprocess.ts ✓, postprocess.ts ✓, indexed.ts ✓ (W[ab] simbólico),
               echo.ts ✓ (resultados dentro de laços e if), loops.ts ✓ (formas de laço),
               loaded.ts ✓ (nomes que o with liga), brackets.ts ✓ (parênteses sem par), printf.ts ✓, history.ts ✓ (% e simplificação automática)
               remember.ts ✓ (f(0) := 1)
               memo.ts ✓ (option remember), assuming.ts ✓
               shims/ ✓ types, core, series, predicates (type, select…), assume, io (printf/ExportMatrix),
               dsolve, linalg, student, orthopoly;
               plots ← tabela
  render/      giac-parse.ts ✓, maple-latex.ts ✓, outputs.ts ✓, plot2d/, plot3d/ (lazy)
  formats/     cws.ts ✓, decode.ts ✓ (UTF-8/Windows-1252), mws/tree.ts ✓, mws/convert.ts ✓,
               mw/xml.ts ✓ + mw/convert.ts ✓ (.mw XML) + mw/math2d.ts ✓ (entrada 2D), import.ts ✓ (abre qualquer formato)
src-tauri/     read/write atômico, arquivos abertos pelo Finder ✓
scripts/       setup-giac.sh ✓, giac-wasm/ ✓ (build do Giac), extract-wasm.mjs ✓, corpus/run-corpus.ts ✓ + report.ts ✓,
               run-sheet.mts ✓ (roda uma worksheet instrução a instrução), probe.mts ✓ (Giac cru)
tests/         unit/ ✓, helpers/giac-node.ts ✓ (Giac em Node), fixtures/mws/ ✓, corpus/ (do usuário, fora do git)
vendor/        giacjs baixado (gitignored, SHA-256 conferido)
```

Fluxo de uma execução: `view` (Enter) → `sheet.executeGroup` (a aba) → `kernel/client` da aba (fila) →
worker → `engine.evaluate`: `split` em instruções → por instrução: `preprocess` (shims) →
`rewriteIndexed` → `caseval` (com o giacjs 1.9: `evalAssignedValue` e `eval(...)` em volta) → erros traduzidos →
`string(ans())` → `postprocess` → `giacToLatex` → `Output[]` → `render/outputs` (KaTeX).
printf/print/lprint saem durante o `caseval` (impressos entre marcas e apanhados por
`watchLog`) e vão para a tela em mensagens `output`, assim como o resultado de cada instrução;
gráficos e arquivos ficam numa lista que `calc_take()` recolhe no fim da instrução. Arquivos a gravar voltam ao
app (`EvalResult.files`), que grava pelo Rust.

Um shim novo = uma entrada em `compat/shims/*.ts` com `examples` (viram testes de ouro em
`tests/unit/shims.test.ts`). Auxiliares em linguagem Giac usam o prefixo `calc_`; nomes
protegidos ganham o sufixo `__`; o pós-processador desfaz os dois na saída.

## Convenções

- Documentação e mensagens de commit em português; identificadores no código em inglês.
- Commits pequenos, um assunto por commit, com testes junto quando houver lógica.
- Testes com **Vitest**. Obrigatórios para `formats/mws` e para cada shim (testes de
  ouro que rodam o Giac WASM em Node: entrada Maple → saída esperada).
- O frontend não chama o Giac diretamente: tudo passa por `kernel/client.ts`.
- Cada shim é uma entrada declarativa na tabela (nome Maple, pacote, tradução, teste).
  Nada de `if` espalhado pelo pré-processador.
- Orçamento de desempenho (medir antes de aceitar uma dependência nova):
  janela utilizável < 500 ms, kernel pronto < 300 ms, memória total < 350 MB com uma
  worksheet média. Bibliotecas pesadas só por `import()` dinâmico.
- Binários do Giac não vão para o git; `scripts/setup-giac.sh` baixa e confere.
- Não usar `npm` globais; `@tauri-apps/cli` fica em devDependencies.

## Comandos

```bash
./scripts/setup-giac.sh          # compila o Giac 2.1 em public/giac (1ª vez ~5 min, em ~/.cache/calc-giac)
npm install
npx tauri dev                     # desenvolvimento
npx tauri build --bundles app,dmg # .app/.dmg sem assinatura
npx tauri build                   # Linux: .deb e AppImage em src-tauri/target/release/bundle/
scripts/release-mac.sh tudo         # .app assinado (Developer ID) + .dmg notarizado e grampeado (ver o cabeçalho do script)
scripts/snap.sh                   # Linux: vieta_<versão>_amd64.snap (usa o public/giac já compilado)
npm test                          # testes
powershell -ExecutionPolicy Bypass -File scripts\msix.ps1 -Sign  # Windows: .appx assinado em src-tauri/target/msix (não instala)
npm run corpus                    # relatório de tests/corpus/ → reports/corpus.md
npx tauri icon src-tauri/icons/icon.svg -o /tmp/icones   # macOS: copiar para src-tauri/icons os do tauri.conf (menos o .ico) e o icon.png
node scripts/windows-icons.mjs    # icon.ico (Windows: sem a margem do macOS); o pacote gera as imagens dele
node scripts/web-icons.mjs        # favicon e ícones da versão web (public/), a partir do mesmo icon.svg
```

`npx vite` sozinho abre a interface no navegador (sem arquivos nem menu nativo), útil para
mexer no visual; configuração em `.claude/launch.json`.

## Armadilhas conhecidas

- **Exceções exnref**: o Node 22 só carrega o `.wasm` com `--experimental-wasm-exnref`;
  `tests/helpers/giac-node.ts` liga a opção por `v8.setFlagsFromString` (vale para testes, corpus e
  scripts que usam o carregador). Scripts que carregam o Giac por conta própria fazem o mesmo.
- `giac_stable.tgz` muda quando o autor publica um stable novo: o SHA-256 em `setup-giac.sh` e
  `build-giac.sh` falha de propósito; conferir e atualizar os dois.
- Recursão infinita ainda trava o worker (não é exceção): o Interromper (D4) resolve.
- `giac.js` cria muitas globais (`out`, `err`, `Module`); o código do worker vai numa IIFE.
- Em Node, carregar `giacwasm.js` com `vm.runInThisContext` e definir `require`,
  `__dirname`, `__filename` globais (o `require` comum sombreia o `Module`).
- Erro de sintaxe do Giac retorna `undef` e a mensagem sai pelo `print` (stdout).
- `maple_mode(1)` e `Digits:=10` precisam ser aplicados a cada novo worker e depois de `restart`
  (o `Engine.init` cuida disso).
- O `caseval` acrescenta o valor aproximado em números exatos (`3/4` → `3/4=0.75`). Por isso a
  saída exibida vem de `string(ans())`, nunca do retorno do `caseval`.
- O worker é módulo ES; o `giac.js` é carregado por `fetch` + eval indireto (equivale a
  `importScripts`). Em Node, passar `Module.wasmBinary` (o `fetch` do Node não lê caminho local).
- O glue do giacjs lê `window.navigator`/`window.innerWidth` ao gerar gráficos (`plot`,
  `vector`); sem `window` o módulo abortava. `installWindowStub` (no `onRuntimeInitialized`, nunca
  antes, senão o Emscripten se acha no navegador) resolve. Com isso o `plot` devolve SVG no
  `caseval` e os pontos amostrados em `string(ans())`. Se algo ainda abortar, o cliente detecta
  (`fatal`), devolve erro ao grupo e sobe outro worker.
- `.mws`: as linhas são quebradas a cada ~70 colunas em qualquer ponto (até no meio de strings);
  descartar todas as quebras literais e tratar `\+` (continuação) e `\n` (quebra real). Os
  arquivos do Maple 6 no Windows são Windows-1252.
- `TextDecoder('windows-1252')` do Node 22 decodifica como Latin-1 (perde “aspas” e —);
  por isso `decode.ts` faz o Windows-1252 à mão.
- Worker threads do relatório não herdam o carregador do `tsx`: o bootstrap registra
  `tsx/esm/api` e importa o script (`new Worker(código, { eval: true })`).
- No .mws, `{SECT 1` foi interpretado como seção recolhida e `{SECT 0` como aberta (a seção raiz
  é sempre 0); não confirmado com o Maple.
- O painel Sobre do macOS ignora `comments`, `authors`, `license` e `website`: o texto vai em
  `credits`, curto para caber sem rolagem. `src-tauri/Info.plist` declara o app em pt-BR, o que
  põe em português os textos do próprio macOS ("Versão", diálogos de arquivo).
- No WebKit, um arrasto começado num `textarea` continua a seleção de texto nas outras entradas
  e lhes dá o foco, mesmo com `preventDefault` no `mousemove`: durante a seleção de linhas a view
  devolve o foco à worksheet (`worksheet/view.ts`). O Chromium do navegador embutido não faz
  isso: testar arrastos também num `WKWebView`.
- No WebKit, `::before` posicionado (os colchetes) fica por cima de botões vizinhos: usar
  `pointer-events: none` nesses pseudo-elementos.
- Testar digitação com `osascript keystroke` engana no teclado ABNT2: teclas mortas (`^`, `~`)
  digitadas rápido chegam fora de ordem no WebKit. Digitar devagar (0,1 s por tecla) para testar.
- Atalhos `⌘.` e `⌘]` não chegam à página no navegador (o browser captura); no app nativo
  quem trata é o menu.
- Entrada (`textarea`) medida fora da página ou dentro de aba escondida tem `scrollHeight` 0: o
  autosize deixava altura zero e o cursor não aparecia (digitar funcionava). A worksheet de uma
  aba entra na página antes de ser desenhada, e `view.relayout()` mede de novo ao trocar de aba.
- No Windows os atalhos são da página (`installPageKeys` em `menu.ts`), que também segura F5,
  Ctrl+R e Ctrl+P do WebView2: recarregar a página perderia o que não foi salvo. Com uma janela
  `dialog` aberta os atalhos não valem (`dialogOpen`).
- No app nativo o `keydown` chega à página **antes** do atalho do menu; `preventDefault` ali
  impede o menu (o ⌘Z de desfazer exclusão e o ⌃Tab das abas usam isso: o item de menu só
  mostra o atalho).
- **O `caseval` original do Giac (1.9 e 2.1) avalia um nível só** (`a:=b+1; b:=5; a` → `b+1`):
  `iprotecteval(g,1,…)` em `gen.cc`. O nosso build troca o 1 por `eval_level` (patch em
  `scripts/giac-wasm/build-giac.sh`). O `Engine.init` testa isso e, se o Giac avaliar um nível
  (giacjs 1.9, `--giacjs`), manda cada instrução como `eval(...)` e o lado direito das atribuições
  como `eval(rhs)`. Esse `eval` em volta de um laço inteiro congelava valores dentro dele
  (`A[k,2] := abs(sigma)` com `fr` mudando a cada volta dava a mesma linha 401 vezes). O
  `calc_simp` faz `regroup(eval(...))`: sem a segunda passada, quocientes aninhados ficam
  `6*1/10*Pi/sqrt(3)`.
- **Recursão**: passando de 100 níveis (`MAX_RECURSION_LEVEL`), o Giac original trocava para o
  `nr_eval`, que devolve lixo (`matrix[matrix[...]]`) ou roda para sempre. O nosso build dá
  "too many levels of recursion". Não subir o limite: a pilha nativa do motor JS acaba entre 250 e
  400 níveis. O `RangeError` que sai daí deixa o Giac inconsistente, e o worker sobe outro.
- **Tabelas do Giac**: entrada ausente vale 0 e guardar 0 apaga a entrada. Por isso as
  leituras/escritas `N[i]` passam por `calc_ix`/`calc_set` (`compat/indexed.ts`), que usam o
  identificador entre crases `` `N[i]` `` (o Giac imprime como `N[i]`).
- No Giac, `a[1] := 7` devolve a tabela (lista, matriz) inteira; o Maple mostra `a[1] := 7`. O
  engine reconhece a escrita (`indexedWrite`) e exibe o valor que o `calc_set` guardou.
- Dentro de `proc` no Giac, `seq(...)` dentro de uma lista com outros elementos vira um
  elemento só; montar listas em laço. Comparar lista ou expressão com `[]`/`0` (`r = []`) gera
  o aviso "the test a==b is performed by checking..."; usar `size(r) = 0` e `type(v)==DOM_INT`.
- Nomes reservados no Giac e livres no Maple (`Gamma`, `Phi`, `epsilon`, `pi`, `step`…):
  `compat/shims/core.ts` (sufixo `__`). `type(x)` do Giac: `DOM_MAP` (tabela), `DOM_LIST`
  (lista, conjunto, sequência e matriz; conjunto tem `subtype` 2), `DOM_IDENT`.
- No Giac, `op` de uma lista com um elemento só (e `seq` de uma volta) devolve uma sequência de
  um elemento, que `int`, `factor` e outros tratam como lista. `op`, `seq` e o `%` passam por
  `calc_unseq([...])` (`compat/shims/core.ts`; o pós-processador desfaz o embrulho na saída). Como
  `add(4)` é erro no Giac, o `add` de um argumento só vira `calc_addall`. Shim que devolva
  sequência toma o mesmo cuidado.
- O `seq` do Giac conta para trás num intervalo invertido (`seq(k, k=1..0)` → `1, 0`; no Maple,
  nada): o intervalo passa por `calc_rng`. O `add` e o `mul` do Giac seguem ali a convenção do
  `sum` (`add(k, k=5..1)` → -9; no Maple, 0 e 1) e passam por `calc_prng`.
- O `mul` do Giac avalia a expressão antes de dar valor ao índice (`k:=7: mul(k, k=1..3)` → 343;
  num `proc` com `local j`, erro; `mul(a[j], j=1..3)` → `a[j]^3`). No intervalo o shim usa o
  `product`, que substitui primeiro; o pós-processador devolve o nome `mul`.
- O `printf` do Giac 1.9 não substitui `%d`/`%g`, `lprint` não existe e `print(k)` num laço sai
  `k:1`: os três viram `calc_emit` e são formatados no TS (`compat/printf.ts`). O `print` do
  Giac em WASM chega ao JS na hora, uma chamada por linha; é o que mostra um laço andando. Quem
  trata essas linhas não pode chamar o `caseval` (ele está rodando).
- **O Giac tem escopo dinâmico**: um local `s` de um auxiliar esconde o `s` do usuário dentro
  de chamadas feitas a partir dele. Auxiliares que avaliam código do usuário prefixam os locais
  (`prefixLocals` em `compat/shims/plots.ts`). Nomes terminados em `_l`, `_m`... podem ser
  lidos como unidades: `calc_l := [x=1]` dá erro.
- O Giac **não junta termos iguais** sozinho (`a+a` fica `a+a`); o Maple sim. Todo resultado passa
  por `calc_simp` (`regroup` em expressões e listas), em `compat/history.ts`, junto com o histórico
  do `%`. Chamar uma função com `[ans()]` quando o resultado é NULL derruba o Giac: guardar
  `[ans()]` numa variável antes.
- **`Int`/`Sum` do Giac não são inertes**: são `int`/`sum` adiados, que se calculam na avaliação
  seguinte (o `calc_simp` reavalia). Por isso `Int`, `Sum` e `Product` viram `Int__` etc. (nomes
  que o Giac não conhece); `value` e `evalf` trocam pelo texto (`subs` não troca nome de função).
- **Resultados dentro de laços e `if`** (`compat/echo.ts`): como no Maple com `printlevel` 1,
  o terminador de fora decide e só o primeiro nível aparece (`printlevel` não é lido). Cada
  instrução do corpo ganha uma chamada a `calc_echo`. A expressão vai primeiro, sozinha, para
  `calc_ev`: dentro de `[...]` o Giac transforma um erro em valor e o laço seguiria. E a sintaxe
  é conferida dentro de um `if` falso, porque entre parênteses o Giac aceita `(k +)`.
- **Formas de laço** (`compat/loops.ts`): o Giac não entende `to n do`, `from a do`, `do` sozinho
  nem `to`/`in` junto com `while`. Os sem `for` ganham o contador `calc_loopN`, declarado local no
  `proc` em volta (global, uma recursão mexeria no laço de quem chamou); a condição do `while`
  vira um `break` no começo do corpo. Laço sem fim usa `for calc_loopN do`: com `while true` o
  Giac exibe `repeat … until`.
- **`` `if`(c, a, b) ``**: o Giac lê como texto. Vira `ifte(c, calc_branch([a]), calc_branch([b]))`,
  que só avalia o ramo escolhido; o auxiliar deixa um ramo ser sequência ou NULL e impede que um
  `else 0` suma do procedimento exibido (o Giac o omite). Um laço instrumentado com o texto cru
  derrubava o WASM.
- **`orthopoly`** (`shims/orthopoly.ts`): `G`, `H`, `L`, `P`, `T`, `U` são letras que o usuário
  usa para outras coisas. Depois de `with(orthopoly)` só as chamadas `P(...)` são traduzidas
  (`compat/loaded.ts`; atribuir à letra a devolve ao usuário), e `P` sozinho segue sendo um
  símbolo: no Giac não há "último nome", e um procedimento guardado na letra faria `m*H` mostrar o
  código dele. Com x decimal a recorrência anda sobre os valores, não sobre os coeficientes.
- Armadilhas do Giac em `proc`: com um parâmetro só, ele recebe a sequência dos argumentos, mas
  `f([x])` chega como lista de um elemento (guardar `[x]` numa variável antes); um corpo que começa
  com `[` é lido como índice da lista de parâmetros; `else 0` some do `if`.
- **Tabelas de lembrança** (`compat/remember.ts`): `f(0) := 1` troca `f` por um procedimento
  gerado em texto. O `expr` que o cria copia para dentro dele o valor dos auxiliares chamados
  (`calc_rmget` aparece embutido), por isso o procedimento se reconhece pelo texto guardado. Locais
  como `calc_f`, `calc_g` ou `calc_s` são lidos como unidades ("unable to convert to integer").
- **Aspas**: o `calc_simp` avalia de novo o que o usuário protegeu; resultado com aspas fora de
  chamadas e índices vai por `calc_hquote` (`eval(…,1)`, sem `regroup` se houver chamadas).
  `x := 'x'` o Giac devolve como o valor antigo: o engine faz `purge` e mostra os nomes. `'x'+'y'`
  sem espaço é lido como o operador `'+'` (o pré-processador separa).
- **Hipóteses** (`shims/assume.ts`): o `assume` do Giac apaga o valor de um nome atribuído (a
  chamada vai num `ifte` que só roda com o nome livre) e `purge` dentro de um `proc` não remove a
  hipótese (o `unassign` de nomes simples emite o `purge` no nível de cima).
- **Ordem dos fatores** (`Engine.nameOrder`, `firstAppearanceOrder` em `render/maple-latex.ts`): o
  Maple ordena os produtos pela posição interna dos nomes, na prática a ordem de digitação; o
  Giac, por critério próprio (`g*h1*m`). Só o `latex` é reordenado, nunca o `text`. Vale para o que
  é nome, índice ou potência de nome já digitado na sessão; coeficiente, funções e somas ficam como
  o Giac pôs. As bases `scripts/_base-*.jsonl` comparam só o `text`, então não mudam.
- **`factor` de inteiro** (`shims/core.ts`): o Giac devolve o número como veio. O shim vira um `ifte` que
  escolhe `ifactor` (só com argumento simples, avaliado duas vezes); um procedimento reavaliaria o
  produto (`2^3*3^2*5` → 360), por isso `isFactorization` (`compat/history.ts`) reconhece o `ifte` e o
  histórico guarda o resultado sem reavaliar. `expand` aplica `trigexpand` e `expexpand`; `collect` monta
  os coeficientes com `coeff` e confere o resultado contra a expressão (senão fica o `collect` do Giac).
- **Reamostragem no zoom 2D**: `Curve.source` (tipos em `plot/types.ts`) existe só em memória; `serialize`
  (`formats/cws.ts`) o retira. Quem muda como uma curva é amostrada em `plot/build.ts` deve manter a
  fonte em dia com a amostragem (`sampleFn`/`sampleParam` moraram lá e hoje estão em `plot/sample.ts`).
- **Entrada 2D do `.mw`** (`formats/mw/math2d.ts`): com `input-equation=""`, o código está só no `display`
  (base64 da serialização `%m` de uma árvore `mrow/mi/mo/mn/mfrac…`). Referências `F` são 1-based sobre a
  ordem de início de cada objeto; as de dois caracteres valem `baixo + 16*(alto-'n') - 10`. Letras gregas
  viram nomes em inglês (`π` → `Pi`, `ω` → `omega`) e `~` é espaço. Os grupos do modo apresentação ficam
  dentro de `<Presentation-Block>`.
- **Versão web** (`docs/versao-web.md`): fora do Tauri os "caminhos" são virtuais (`web:3/x.vws`,
  `web:dl/x.vws` = só download; `webfiles.ts`). O worker acha o motor por `../giac/` relativo a si
  mesmo (no `vite dev`, `/giac/`), e o `base` do Vite é `./` só com `--mode web`. `Sheet.markDirty`
  chama `host.edited` a cada edição (o rascunho do navegador), não só na primeira.
- **`?nome`** (ajuda): o `splitStatements` trata `?` no começo de uma instrução como pedido de ajuda até
  o fim da linha, sem terminador. O engine responde com `help/help.ts` (linhas de `text`), nunca com o
  `?` do Giac, que devolve HTML em inglês com nomes do Xcas. Um exemplo novo em `help/topics.ts` tem de
  rodar sem erro (`tests/unit/help.test.ts`).
- **Infinito**: o `infinity` do Giac é o sem sinal (integrais e limites davam `undef`). O do
  usuário vira `plus_inf`; na saída o positivo (`+infinity`) perde o sinal e o sem sinal, que só
  vem de contas como `1/0` e `limit(1/x, x=0)`, aparece como `undefined`.
- **Parênteses sem par**: sem `;`, o Giac fecha o que falta ("adding 1 ) at end of input") e
  calcula outra expressão; um `(` aberto também engole o `;` na separação das instruções. O engine
  confere cada instrução antes (`compat/brackets.ts`) e não a manda ao Giac.
- No modo Maple do Giac **não há `try`/`catch`**: o `solve` escolhe entre `csolve` e `solve` pelo
  formato da equação (polinomial/racional na incógnita → `csolve`, que dá raízes complexas).
- **Somas do `student`**: com mais de 100 partes e outras letras no integrando elas ficam
  indicadas (`calc_Sum(termo, calc_ik=1..n-1)`, mostrada como `Sum` em `k`). Calculadas na hora,
  1200 frações com um parâmetro levavam 0,3 s e laços com `subs` depois não terminavam em tempo
  útil. `value`/`evalf` calculam (atribuindo `calc_Sum` por um instante, sem passar por texto);
  `diff`, `solve`, `fsolve` e os gráficos passam por `calc_desum`, senão o Giac devolve
  `diff(calc_Sum,0)` ou um gráfico vazio.
- **Nomes temporários no Giac**: a tabela de variáveis guarda o ponteiro do nome, não uma
  cópia (`sto` em `prog.cc`). O `ilaplace` original (e o `desolve` de sistemas) fazia
  `assume` sobre um nome local, apagado em seguida: depois uma variável ou auxiliar sumia
  (`assign` sem efeito) e o `restart` não resolvia. Corrigido no nosso build; o giacjs 1.9
  (`--giacjs`) segue assim. Um teste que falha só na suíte inteira pede olhar o `VARS()`: nome
  vazio ou com bytes soltos é esse tipo de erro.
- **O `odesolve` do Giac para depois de 1000 passos sem avisar** (sem `curve`, devolve
  `[t_parado, estado]` no lugar do estado): o `calc_oderun` (`shims/plots.ts`) continua de onde
  parou e, se o passo encolhe demais (singularidade), diz até onde foi. De dentro de um `proc` o
  Giac não troca um elemento de uma lista global (`L[k] := v`): refazer a lista.
- **Eventos do `dsolve` numérico** (`calc_odeevents`): o Giac trata como zero o que está abaixo
  de 1e-12, então o instante do evento deixa um resíduo desse tamanho. Logo depois de um evento
  vai um trecho mínimo (1e-8) até ele voltar a valer, e saltos a menos de 1e-6 um do outro viram
  erro (bola quicando para sempre). Nos auxiliares, o `#` de um texto se escreve
  `char(35)` (ver "`..` e `#` em textos").
- **`x` e `t` aplicados a um argumento** eram, no Giac original, a identidade: `x(0)` valia 0 e
  `x(t+h)` virava `t+h`, sem aviso (`gen::operator()` em `gen.cc`). Corrigido no nosso build,
  só no modo Maple; o giacjs 1.9 (`--giacjs`) segue assim.
- **Índices no modo Maple começam em 1**, e `L[0]` não é erro: devolve o último elemento.
- **Uma lista com sequência dentro, passada direto a um procedimento** (`f([seq(i, i=1..3)])`,
  `f([op(L)])`, `f([$1..3])`), chegava no Giac original com um elemento só, e o procedimento
  calculava errado sem aviso (`eval_except_equal` em `usual.cc`). Corrigido no nosso build, só no
  modo Maple e só dentro de listas e conjuntos; o giacjs 1.9 (`--giacjs`) segue assim, e por isso
  `calc_operands` (`shims/predicates.ts`) ainda faz `eval` na lista. Entre argumentos soltos
  (`f(1, op(L))`) a sequência continua num argumento só, e um procedimento do usuário dá erro:
  `calc_set` e `calc_remember` contam com isso.
- **Procedimento chamado de dentro de uma lista** (`calc_rmo[1](x)`): o Giac troca, nos
  auxiliares que ele chama, os nomes globais pelos valores, e uma escrita numa tabela global
  falha. `compat/memo.ts` só toca a tabela por `expr` num texto.
- Uma **tabela do Giac apaga uma lista só de zeros** (`[0]` conta como zero).
- O `type` do Giac tem um argumento; o do Maple é o shim `type` (`shims/predicates.ts`), que vira
  códigos numéricos. Textos dentro de um `add` fazem o Giac reclamar.
- O `dsolve` do Giac recusa variáveis que são parâmetros de `proc` e não aceita `D(x)(0)=b`;
  ver `compat/shims/dsolve.ts`. Dentro dos argumentos ele troca o nome `y` por `y(t)`: nomes de
  funções passados a um auxiliar ali vão como texto.
- No Giac em modo Maple, `assign(u(t) = e)` criava uma tabela (`u(t) := e` cria função). O
  shim monta `u := unapply(...)` em texto: chamado direto dentro de um auxiliar, o `unapply`
  usa o nome do local como variável. Argumento de `proc` com `a = 2` chega sem avaliar o lado
  esquerdo; `op(f(x, y))` devolve `[f, sequência]`.
- Sistemas de EDO o Giac só resolve como `Y' = A*Y + b` (`desolve`, chamado fora de `proc`). Um
  `error` dentro dos argumentos do `desolve` vira só "bad Argument Value": o auxiliar guarda o
  motivo e quem reclama é o de fora. Ele escreve `sqrt(delta^2)` como `abs(delta)` e, sem
  conseguir resolver, devolve `ilaplace`/`rootof`. `ratnormal` simplifica sem trocar
  `exp(3*t)` por `exp(t)^3`.
- **`readdata`** (`shims/io.ts`): o Giac não tem como chamar o JavaScript e receber resposta, e o
  `caseval` não é reentrante. O `calc_readdata` imprime o pedido; o motor, ainda dentro do `print`, lê o
  arquivo (`kernel/read-file.ts`: `XMLHttpRequest` síncrono ao protocolo `asset:` do Tauri, ligado em
  `tauri.conf.json` para qualquer caminho) e o grava no disco em memória do Giac, de onde o `read` o
  traz, com um byte a mais no fim (a marca de fim de arquivo). Conferido no WebView2; no WebKit, não.
- **`..` e `#` em textos**: o lexer original do Giac põe um espaço antes de todo `..` que não tenha um
  e, no modo Maple, troca `#` por `//`, até dentro de strings (`printf("Aguarde...")` saía `Aguarde ...`,
  `"../a.txt"` virava `" ../a.txt"`, `"item #3"` saía `item //3`). Corrigido no nosso build (patch no
  `input_lexer.cc`); o giacjs 1.9 (`--giacjs`) segue assim, e por isso os auxiliares continuam com
  `char(35)`.
