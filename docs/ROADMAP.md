# Roteiro

Cada fase termina com algo que se usa, com testes passando e com commits pequenos.
As decisões marcadas com ❓ precisam da sua aprovação antes de começar.

## Fase 0: verificação e spike ✅

Giac WASM verificado (GPL-3.0), spike no Tauri funcionando. Ver `fase0-spike.md`.

## Fase 1: worksheet no estilo Maple 6

1. Esqueleto do projeto na raiz (Tauri + Vite + Vitest), `setup-giac.sh` movido para `scripts/`.
2. `kernel/`: worker com RPC tipado, fila de execução, **restart** e **interromper** (terminate).
3. Modelo da worksheet: seções → grupos de execução → (entrada | texto) + saída.
4. View: prompt `> `, entrada vermelha monoespaçada, saída 2D centralizada em azul (KaTeX).
5. Teclas: Enter executa o grupo e vai para o próximo (cria um se for o último);
   Shift+Enter quebra linha; `;` mostra, `:` suprime; várias instruções numa linha.
6. Parágrafos de texto e seções recolhíveis (triângulo à esquerda, como no clássico).
7. Mensagens de erro no formato `Error, (in f) ...`, em magenta.
8. Barra de ferramentas mínima: restart, interromper, executar tudo.

**Pronto quando**: abro o app, digito os comandos do dia a dia e a experiência lembra o
Maple 6; janela utilizável em < 500 ms.

## Fase 2: camada de compatibilidade Maple

1. Pré-processador com tokenizador próprio (respeita strings, comentários `#`, aspas `'...'`).
2. `%`, `%%`, `%%%` com histórico próprio; `restart`; aspas de não-avaliação; `assume`/`about`.
3. `with(pacote)`: imprime a lista de funções e ativa os shims do pacote.
4. Tabela de shims em `compat/shims/`: `linalg`, `plots`, `student` primeiro.
5. Pós-processador: nomes (atan→arctan…), `I`, matrizes, sequências, formato de erros.
6. Opções de plot: `color`, `style`, `numpoints`, `view`, `thickness` (mapeadas para o
   que a lib de gráficos usar).

**Pronto quando**: as worksheets do corpus passam sem erro nos comandos mais frequentes.
A ordem dos shims vem do relatório da Fase 3.

## Fase 3: arquivos .mws

> Proposta: fazer o **parser e o relatório headless antes** da Fase 2 (logo depois da 1),
> para que o relatório decida a ordem dos shims. ❓

1. Lexer/parser do .mws (texto com chaves aninhadas): seções, texto, entradas;
   ignora as saídas armazenadas. Testes com trechos reais.
2. Abrir .mws no app e reexecutar.
3. `scripts/run-corpus.ts`: roda `tests/corpus/*.mws` em Node e gera
   `reports/corpus.md` com comandos que falham ou não existem, ordenados por frequência.
4. Salvar no formato próprio `.lousa` (JSON versionado). ❓ formato
5. Exportar .mws: depois.

**Preciso de você**: algumas worksheets .mws suas para `tests/corpus/` (podem ficar fora do
git se forem pessoais).

## Fase 4: gráficos e empacotamento

1. Escolha da lib de gráficos com medição (tamanho, tempo do primeiro plot, memória). ❓
2. `plot` → `plot3d` → `implicitplot` → `display` → `animate`, nessa ordem.
   Os dados vêm do Giac (amostragem numérica) e a lib só desenha.
3. `.app` e `.dmg` sem assinatura (abrir com Ctrl+clique → Abrir na primeira vez).

## Depois

- Exportar .mws; impressão/PDF; paleta de símbolos; ajuda `?comando`.
- Avaliar Giac stable (2026) compilado para WASM, se a 1.9.0 ficar limitada.
