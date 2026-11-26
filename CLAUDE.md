# Calc

App desktop para macOS (Apple Silicon) que reproduz a experiência de worksheet do Maple 6
clássico: leve, rápido, offline, aceitando os comandos do Maple. O motor simbólico é o Giac
(do Xcas) em modo de compatibilidade Maple.

**Marca**: nunca usar o nome, o logo, os ícones nem a identidade visual do Maple (marca
registrada da Maplesoft) em código visível ao usuário, interface, ícone, nome do bundle ou
documentação de usuário. Falar em "comandos no estilo Maple" ou "compatível com worksheets
.mws" é aceitável. O nome da pasta do projeto (`maple/`) é só local.

## Estado

- Fase 0 concluída (ver `docs/fase0-spike.md`). Nome, formato de arquivo, ordem das fases e
  gráficos definidos com o usuário em 2026-11-26. Aguardando aprovação final para a Fase 1.
- `spikes/tauri-giac/` é descartável: serve de referência, não de base de código.

## Decisões

| # | Decisão | Por quê | Alternativa guardada |
|---|---|---|---|
| D1 | **Tauri 2** + TypeScript/Vite, sem framework de UI | `.app` de ~9 MB, abre rápido, WebKit do sistema | — |
| D2 | **Giac em WASM** (giacjs oficial, Giac 1.9.0) num **Web Worker** | Carrega em ~85 ms, nada de processo externo, mesmo código roda em Node para testes | Sidecar nativo (Giac stable 2026) se faltar desempenho ou funções; compilar Giac stable para WASM com Emscripten |
| D3 | `.wasm` separado do base64 (`scripts/extract-wasm.mjs`) e carregado por streaming | Cola de 327 KB em vez de 19 MB; menos memória e parse | — |
| D4 | Reiniciar e interromper = `worker.terminate()` + novo worker | WASM não tem cancelamento; o restart sai barato | — |
| D5 | **KaTeX** a partir de `latex(...)` do Giac | Síncrono, pequeno, rápido; MathJax é mais pesado | MathML do Giac (vem com DOCTYPE XHTML, precisaria de limpeza) |
| D6 | Camada de compatibilidade **em TypeScript**, no worker: pré-processa a entrada Maple e pós-processa a saída do Giac | Uma tabela de shims fácil de estender e testável em Node | Shims escritos em linguagem Giac carregados no boot (dá para misturar) |
| D7 | Histórico de `%`/`%%`/`%%%` mantido pela camada de compat | `ditto` não existe e `ans()` do Giac é poluído pelas chamadas internas | — |
| D8 | Formato próprio `.cws` (Calc WorkSheet) = **JSON versionado** (`{"format":"calc-worksheet","version":1,...}`: árvore de seções/grupos/texto/entradas, saídas em cache opcionais) | Texto, fácil de diff e de migrar; aprovado | — |
| D9 | Gráficos: **desenho próprio em Canvas 2D** (plot, implicitplot, display, animate) + **three.js só para 3D** (plot3d), carregado por `import()` dinâmico. O Giac faz a amostragem; o front só desenha | O mais leve e o único jeito de reproduzir o visual dos gráficos do Maple 6 (eixos, cores, estilos `patch`/`wireframe`). Escolhido pelo agente a pedido do usuário; entra na Fase 4 | Plotly (pesado, cara de dashboard); JSXGraph (2D) |
| D10 | Licença do projeto: **GPL-3.0-or-later** | Exigência da GPL do Giac se o app for distribuído | — |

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

Estrutura planejada:

```
src/
  main.ts
  worksheet/   model.ts, view.ts, keys.ts, commands.ts
  kernel/      client.ts, worker.ts, giac-loader.ts (web e node)
  compat/      preprocess.ts, postprocess.ts, history.ts, errors.ts
               shims/ core.ts, linalg.ts, plots.ts, student.ts   ← tabela Maple → Giac
  render/      math.ts, plot2d/ (canvas próprio), plot3d/ (three.js, lazy)
  formats/     mws/ (lexer.ts, parser.ts), cws.ts
src-tauri/     comandos de arquivo e menu
scripts/       setup-giac.sh, extract-wasm.mjs, run-corpus.ts
tests/         unit/, corpus/ (.mws do usuário, fora do git se forem pessoais)
vendor/        giacjs baixado (gitignored, SHA-256 conferido)
```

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
./scripts/setup-giac.sh          # baixa e prepara o Giac
npm install
npx tauri dev                     # desenvolvimento
npx tauri build --bundles app,dmg # .app/.dmg sem assinatura
npx vitest                        # testes
```

(Na Fase 0 esses comandos valem dentro de `spikes/tauri-giac/`.)

## Armadilhas conhecidas

- `giac.js` cria muitas globais (`out`, `err`, `Module`); o código do worker vai numa IIFE.
- Em Node, carregar `giacwasm.js` com `vm.runInThisContext` e definir `require`,
  `__dirname`, `__filename` globais (o `require` comum sombreia o `Module`).
- Erro de sintaxe do Giac retorna `undef` e a mensagem sai pelo `print` (stdout).
- `maple_mode(1)` precisa ser chamado a cada novo worker (inclusive depois de restart).
