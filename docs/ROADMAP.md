# Roteiro

Cada fase termina com algo que se usa, com testes passando e com commits pequenos.
Ordem combinada em 2026-11-26: o suporte a .mws vem **antes** da camada de compatibilidade,
para que o relatório do corpus decida quais comandos adaptar primeiro.

## Fase 0: verificação e spike ✅

Giac WASM verificado (GPL-3.0), spike no Tauri funcionando. Ver `fase0-spike.md`.

## Fase 1: worksheet no estilo Maple 6 ✅

Concluída em 2026-11-26. Medido no app release: janela em ~275 ms (≈600 ms na primeira
abertura após o build), kernel pronto em ~100 ms, ~300 MB de memória (app + WebContent).

1. Esqueleto do projeto na raiz (Tauri + Vite + Vitest), `setup-giac.sh` movido para `scripts/`.
2. `kernel/`: worker com RPC tipado, fila de execução, **restart** e **interromper** (terminate).
3. Modelo da worksheet: seções → grupos de execução → (entrada | texto) + saída.
4. View: prompt `> `, entrada vermelha monoespaçada, saída 2D centralizada em azul (KaTeX).
5. Teclas: Enter executa o grupo e vai para o próximo (cria um se for o último);
   Shift+Enter quebra linha; `;` mostra, `:` suprime; várias instruções numa linha.
6. Parágrafos de texto e seções recolhíveis (triângulo à esquerda, como no clássico).
7. Mensagens de erro no formato `Error, (in f) ...`, em magenta.
8. Barra de ferramentas mínima: restart, interromper, executar tudo.
9. Salvar e abrir no formato próprio `.cws` (JSON versionado).

**Pronto quando**: abro o app, digito os comandos do dia a dia, salvo e reabro, e a
experiência lembra o Maple 6; janela utilizável em < 500 ms.

## Fase 2: arquivos .mws e relatório do corpus ✅

Concluída em 2026-11-26 sem o corpus do usuário. O leitor foi conferido em 16 worksheets
reais (Maple 6/7; Mac, Windows, Solaris; com seções, entradas 2D e gráficos): zero divergências
de comprimento de string. O relatório rodou nelas (567 instruções em ~2 s, sem quedas).

1. Lexer/parser do .mws (texto com chaves aninhadas): seções, texto, entradas;
   ignora as saídas armazenadas. Testes com trechos reais.
2. Abrir .mws no app (vira uma worksheet `.cws`) e reexecutar.
3. `scripts/run-corpus.ts`: roda `tests/corpus/*.mws` em Node e gera
   `reports/corpus.md` com os comandos que falham ou não existem, ordenados por frequência.
4. Exportar .mws: depois.

**Preciso de você**: algumas worksheets .mws suas para `tests/corpus/` (podem ficar fora do
git se forem pessoais).

## Fase 3: camada de compatibilidade Maple

A ordem dos itens 4 e 5 segue o relatório da Fase 2.

1. Pré-processador com tokenizador próprio (respeita strings, comentários `#`, aspas `'...'`).
2. `%`, `%%`, `%%%` com histórico próprio; `restart`; aspas de não-avaliação; `assume`/`about`.
3. `with(pacote)`: imprime a lista de funções e ativa os shims do pacote.
4. Tabela de shims em `compat/shims/`: `linalg`, `plots`, `student` primeiro.
5. Pós-processador: nomes (atan→arctan…), `I`, matrizes, sequências, formato de erros.
6. Opções de plot (`color`, `style`, `numpoints`, `view`, `thickness`) traduzidas para a
   estrutura de dados que o renderizador da Fase 4 vai desenhar.

Diferenças já observadas na Fase 1 (entram aqui, na ordem que o relatório indicar):

- Erro de sintaxe em qualquer instrução deve impedir o grupo inteiro de rodar (o Maple faz o
  parse de tudo antes de avaliar); hoje as instruções anteriores ao erro rodam.
- Laços `for … od;` mostram só o último valor; o Maple mostra cada atribuição (printlevel).
- `ifactor` deve sair como `(274177) (67280421310721)`; `Int`/`Diff` inertes viram
  `integrate`/`diff` não avaliados; `printf` do giacjs não substitui `%d`; `print(x)` loga `x:x`.
- `vector(...)` derruba o módulo WASM (acessa `window`): precisa de shim.
- Ordem dos termos difere (`9 + x^3` vs. `x^3 + 9`).

Achados da Fase 2 (relatório sobre 16 worksheets de terceiros; refazer com o corpus do usuário):

- `with` não existe no Giac (aparece em todas as worksheets): prioridade.
- Funções ausentes: `stackmatrix`, `interface`, `kernelopts`, `intparts` (student).
- `diff(S, b$2)` falha; `Phi(…)` colide com a função de Euler do Giac (nomes protegidos do
  Giac que o Maple usa como símbolos: Phi, …); `implicitplot` dá "variables must be free";
  `animate` falha.
- Texto com matemática em linha (XPPEDIT) aparece em forma linear (`x^2`); poderia ser 2D.

**Pronto quando**: o relatório do corpus não mostra falhas nos comandos mais frequentes.

## Fase 4: gráficos e empacotamento

1. Renderizador 2D próprio em Canvas (eixos, ticks, legendas, estilos do Maple 6).
2. `plot` → `plot3d` (three.js, carregado sob demanda) → `implicitplot` → `display` →
   `animate`, nessa ordem. Os pontos vêm do Giac; o front só desenha.
3. `.app` e `.dmg` sem assinatura (abrir com Ctrl+clique → Abrir na primeira vez).

## Depois

- Exportar .mws; impressão/PDF; paleta de símbolos; ajuda `?comando`.
- Avaliar Giac stable (2026) compilado para WASM, se a 1.9.0 ficar limitada.
