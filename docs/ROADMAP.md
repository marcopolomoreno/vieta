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

Corpus do usuário recebido em 2026-11-27 (`tests/arquivos-mws/`, fora do git); relatório
rodado; ver a Fase 3.

## Fase 3: camada de compatibilidade Maple (em andamento)

Situação em 2026-11-27: base e prioridades 1 e 2 feitas. No corpus do usuário, de 75% para
95% das instruções executando, sem quedas do kernel e sem funções desconhecidas. O que sobrava
(`dsolve(..., numeric)`/`odeplot`, feito na Fase 4, e `conjugate(x) := ...`, feito em
2026-11-30) está resolvido. Feitos também: abrir `.mw`; instrução sem `;` aceita por padrão
(menu Avaliar → "Exigir ; ou : no fim" para o comportamento do Maple 6); avaliação completa
no nível de cima (o Giac avaliava um nível só); `W[ab]` simbólico mesmo com `W` tabela.

Ordem definida pelo relatório do corpus do usuário (2026-11-27): 4 .mws do Maple 6, 5 .mw do
Maple 2020 (entradas extraídas), o Apêndice D da tese (Maple 6, transcrito do PDF) e soluções
dos problemas do pptx. 321 instruções; 75% executam, 15% dão erro, 7% chamam funções ausentes,
e o kernel caiu em 3 das 5 worksheets .mw.

Base (antes dos shims):
1. ✅ Pré-processador com tokenizador próprio (respeita strings, comentários `#`, aspas `'...'`,
   crases) e reescrita da saída (pós-processador); tabela declarativa de shims em `compat/shims/`.

Prioridade 1: quebram as worksheets de pesquisa (equações de Bloch)
2. ✅ **Nomes protegidos do Giac usados como símbolos**: `Gamma` (33 erros "gen [int]" ao fazer
   `Gamma['12'] := …`), `Phi`, e outros. Renomear por baixo dos panos e desfazer na saída.
3. ✅ **`Re`, `Im`, `conjugate`** → `re`, `im`, `conj`; `conjugate(x)` como incógnita no `solve`.
4. ✅ **`seq(f, v in L)`** e `for v in L do` (sintaxe do Maple moderno; hoje devolve `[[]]`).
5. ✅ **`solve`**: devolver conjunto `{…}` como o Maple e manter ponto flutuante quando a entrada
   tem floats (o Giac converte para racionais com centenas de dígitos).
6. ✅ **Robustez** (as quedas eram efeito cascata; sumiram com os shims): hoje entradas ruins abortam o WASM em vez de dar erro (ver decisão abaixo).

Prioridade 2: comandos frequentes
7. ✅ `with(pacote)`: lista de funções e ativação; `student` (`trapezoid`, `simpson`, `leftsum`…),
   `LinearAlgebra` (`Matrix`, `Vector`, de lista e de tabela), `linalg`, `VectorCalculus`
   (`Gradient`).
8. ✅ `printf`/`sprintf`/`lprint`/`print` com `%d %g %f %e %s`, inclusive dentro de laços e
   procedimentos (hoje o que é impresso dentro de um laço some, e `printf` não substitui `%`).
9. ✅ (falta `numeric` e `odeplot`) `dsolve` devolvendo `x(t) = …` (para `rhs` funcionar); `dsolve(…, numeric)` como
   procedimento; `odeplot`.
10. ✅ `unassign` → `purge`; `ExportMatrix`/`writedata` (gravar arquivo pelo backend Rust).

Prioridade 3: fidelidade da worksheet
11. ✅ (falta o resto) `%`, `%%`, `%%%`, inclusive `evalf(%)` de sequência; simplificação automática
    (`a+a` → `2a`, `q*q` → `q^2`) com `regroup`. ✅ Aspas de não-avaliação: `'x'`, `y := 'x'` e
    `x := 'x'` aparecem como no Maple (2026-11-30). ✅ `assume`, `additionally`, `about` e `is`,
    com os tipos do Maple (`positive`, `posint`, `RealRange`…) (2026-11-30). ✅ `assuming` numa
    instrução de nível de cima (2026-11-30). ✅ `a~` na entrada vale `a` (2026-12-02). Falta: o til na
    saída (o Maple mostra `a~` para nomes com hipótese), `assuming` dentro de laços e procedimentos
    (dá erro de propósito: o `purge` do Giac não tira a hipótese dentro de um `proc`) e `is` responder
    `false` onde o Giac não decide (hoje `FAIL`).
12. Erro de sintaxe impede o grupo inteiro; laços com `;` mostram cada atribuição (printlevel).
13. Saída: ✅ `ifactor` como `(274177) (67280421310721)` (2026-11-30); ✅ `Int`/`Sum`/`Product` inertes (com `value` e
    `evalf`); aviso "using implicit multiplication" traduzido. ✅ Ordem dos fatores de um produto
    (2026-12-01): o Maple guarda os produtos pela posição interna dos nomes, que na prática é a ordem
    de digitação (`m g h1`, e não `g*h1*m` do Giac). O engine guarda a ordem de primeira aparição
    dos nomes por kernel (zerada no `restart`) e `giacToLatex` reordena só os fatores que são nome,
    índice ou potência de um nome já visto; o `text` (copiar) segue o Giac. Falta: ordem dos termos
    de uma soma (no Maple depende de onde cada termo foi alocado), nomes que a biblioteca do Maple
    já traz (x, y, t…) e a posição de funções (`sin(x)`) entre os fatores.
14. Opções de plot (`color`, `style`, `numpoints`, `view`, `thickness`) para a Fase 4.
15. ✅ Resultados errados sem aviso, achados por sondagem (2026-11-30):
    - `series`/`taylor`: ordem do Maple, O(x^n) com padrão `Order`; `series(f, x, 3)` expandia
      em torno de x = 3.
    - `type` (devolvia "vector"), `whattype`, `select(isprime, L)` (lista vazia), `remove`,
      `ormap`, `andmap`.
    - `simplify(e, trig)` devolvia `e, trig`; `symbolic` agora tira os módulos.
    - `read`/`save` derrubavam o kernel ou davam `undef`; agora dão erro.
    - `option remember` era ignorado (`fib(40)` não terminava); `forget`. Guarda as chamadas do
      procedimento a ele mesmo e as entradas de `f(0) := 1`.
    - Um `[seq(…)]`, `[op(…)]` ou `[$a..b]` passado direto a um procedimento chegava como lista
      de um elemento. Era do Giac: patch em `scripts/giac-wasm/build-giac.sh`. O mesmo patch
      acertou `assign(eqs)` com `eqs` sequência, `printf`/`sprintf` com uma sequência nos
      argumentos, `plot(…, opts)` e `display(seq(…))`, que não faziam nada.

Falta, do que a sondagem achou:
- `f(1, op(L))` com `f` do usuário dá erro: entre argumentos soltos a sequência não se desfaz
  (no Maple, sim). Desfazer no Giac quebra `calc_set` e `calc_remember`, que teriam de mudar.
- ✅ (2026-12-01) `evalf[5](x)`, `op(0, f(x))`, `argument`, `convert(L, `+`)`/`convert(L, `*`)`;
  `interface`, `kernelopts` e `gc` não mostram nada (o Maple devolveria o valor anterior da opção).
- `nargs`/`args`: o Giac não tem como um `proc` sem parâmetros ou com uma lista variável ver os
  argumentos (`proc(a)` recebe a sequência, mas `f()` dá erro de contagem); fazer exigiria reescrever o
  cabeçalho de todo procedimento que use `nargs` ou `args`. `try`: o modo Maple do Giac não tem
  `try`/`catch`. `op(0, sin(x))` sai `'sin'` (aspas do Giac).
- `assigned`/`evaln`, `indices`/`entries`, `array`, `D[1](f)`, `isolate`, `rationalize`, `radsimp`
  (o `normal` do Giac erra com raiz de símbolo: `1/(a+sqrt(b))` dá `1/(a+1)`), `parse`, `allvalues`;
  os pacotes `numtheory`, `combinat`, `ListTools`, `Statistics`, `inttrans` e `plottools`.

Também observado: `diff(S, b$2)`, `implicitplot` ("variables must be free"), `animate`,
`stackmatrix`, `interface`, `kernelopts`; texto com matemática em linha (XPPEDIT) em 1D.

**Pronto quando**: o relatório do corpus não mostra falhas nos comandos mais frequentes e as
worksheets de Bloch rodam até o fim sem queda do kernel.

## Fase 4: gráficos e empacotamento

Em andamento desde 2026-11-27.

1. ✅ Renderizador 2D próprio em Canvas (`render/plot2d.ts`): eixos normal/boxed/frame/none,
   marcas 1-2-5, grade, legenda, título, símbolos, tracejados, escala log, `filled`,
   coordenadas ao passar o mouse sobre as curvas (`render/plot-hit.ts`), menu para copiar ou
   salvar a imagem (PNG).
2. ✅ Amostragem no worker (`plot/build.ts`): o Giac avalia os argumentos e o TypeScript
   compila as expressões para JavaScript (`plot/compile.ts`), com refinamento adaptativo; o
   que não compila vai ao Giac em lote. Comandos: `plot`, `plot3d`, `display`, `animate`,
   `animate3d`, `pointplot`, `listplot`, `polarplot`, `implicitplot`, `contourplot`,
   `densityplot`, `fieldplot`, `gradplot`, `textplot`, `polygonplot`, `logplot` e afins,
   `spacecurve`, `pointplot3d`, `complexplot`, `arrow`, `odeplot`, `DEplot`,
   `phaseportrait`, `dfieldplot`.
3. ✅ `dsolve(..., numeric)` (também `output=listprocedure`) com o RK45 nativo do Giac.
4. ✅ 3D com three.js carregado sob demanda (`render/plot3d.ts`), um WebGLRenderer só.
5. ✅ `.app` e `.dmg` sem assinatura (abrir com Ctrl+clique → Abrir na primeira vez).
6. ✅ Redimensionar o gráfico com o mouse (alça no canto); o tamanho vai para o `.cws` (`size`).

7. ✅ `contourplot3d` (curvas de nível cada uma na sua altura; `filled=true` junta a
   superfície) e `style=contour`/`patchcontour` no `plot3d` e no `display`, que não desenhavam
   as curvas (2026-11-30). A junção das curvas de nível não se quebra mais perto de zero.

8. ✅ `tubeplot`, com uma ou várias curvas, `radius` constante ou variando em `t`,
   `numpoints` e `tubepoints` (2026-11-30). ✅ Cor como função (2026-12-02): `color = f(x, y)` no
   `plot3d` e `color = f(t)` no `tubeplot` valem como matiz (`HUE`) de cada ponto; campo `hue` por
   superfície no `.vws`, opcional, aprovado. Falta: `color = [r, g, b]` com funções (RGB).

9. ✅ Corrigido (2026-11-30): no `dsolve` numérico o Giac parava depois de 1000 passos sem
   avisar, e `sol(t)` e os gráficos saíam errados em intervalos longos ou sistemas rígidos
   (`s(20)` de um oscilador dava 17,04). Numa singularidade sai um erro, e a curva termina ali.

10. ✅ `events` no `dsolve` numérico: `halt` (com o aviso do Maple) e mudanças de estado, como
    a bola que quica; vale para `sol(t)`, `odeplot` e `plot` (2026-11-30). Falta: condições,
    procedimentos como ação e as outras formas do Maple.

11. ✅ `shading` (`xyz`, `xy`, `z`, `zgrayscale`, `zhue`, `none`), `lightmodel` (`none`,
    `light1`…`light4`), `light` e `ambientlight` no 3D (2026-11-30). As cores e as luzes são
    aproximações; campos novos opcionais no .cws, aprovados.

12. ✅ `implicitplot3d` (equações, conjuntos e funções; `grid`, 20 pontos por direção), com
    malha de triângulos própria (2026-11-30).

13. ✅ `dsolve(sys, numeric)` sem a lista das funções (saem das derivadas, em ordem alfabética);
    equações e condições iniciais guardadas em variáveis, com ou sem a lista, também no
    `dsolve` simbólico (2026-11-30).

14. ✅ Zoom no gráfico 2D (2026-12-01): arrastar na área do gráfico desenha um retângulo e dá zoom
    nele; duplo clique, o botão "Restaurar" ou o menu do botão direito voltam à janela original. O
    zoom não vai para o `.cws` e zera ao reexecutar; vale para todos os quadros de uma animação.
    Reamostragem (2026-12-02): `plot` de função, paramétrica e polar guardam como foram amostradas
    (`Curve.source`, só em memória, não vai para o `.vws`) e o zoom as amostra de novo na janela
    nova, em JS (`plot/sample.ts`); curvas sem expressão compilável (pontos, `dsolve` numérico,
    funções do usuário) continuam recortadas. No 3D (2026-12-02): ⌘/⌥/Ctrl + rolagem, pinça do
    trackpad e duplo clique ou menu do botão direito para restaurar (só aproxima a câmera).
15. ✅ Escala 1:1 no gráfico 2D (2026-12-01): o `scaling=constrained` do Maple já valia; o menu do
    botão direito ganhou "Escala 1:1" (liga e desliga na hora, sem ir ao `.cws`; desabilitado com
    eixo logarítmico), que vale por cima da opção do comando.
16. ✅ Extensão `.vws` no lugar de `.cws` (2026-12-01): salvar, filtros de abrir/salvar e associação
    do Finder usam `.vws`; o `.cws` antigo continua abrindo (e "Salvar" num `.cws` aberto grava no
    próprio arquivo; "Salvar como" sugere o nome `.vws`). O módulo `formats/cws.ts` não mudou de nome.
17. ✅ `?nome` (2026-12-01): ajuda curta em português na worksheet, sem `;` (vai até o fim da linha).
    `?` sozinho lista os comandos; aceita `?pacote,nome` e `?nome[opção]`; nome desconhecido sugere
    parecidos. A tabela escrita à mão (`src/help/topics.ts`, ~70 comandos) tem os exemplos rodados
    pelo teste; comandos só com shim ganham ajuda gerada dos exemplos dele. Não usa o `?` do Giac
    (inglês, sintaxe do Xcas). Falta: mais comandos na tabela e um painel em vez de saída de texto.
    Achados ao escrever os exemplos, corrigidos em 2026-12-02: `factor(360)` devolvia 360, `expand(sin(x+y))`
    não expandia e `collect` saía em forma de Horner (shims `factor`, `expand` e `collect`).
18. ✅ Versão web, base (2026-12-02; `docs/versao-web.md`): `npm run build:web` gera um site estático
    que roda em qualquer pasta (caminhos relativos, URL do `.wasm` com hash); salvar e abrir por
    seletor (gravação direta no Chrome/Edge) ou download, arrastar e soltar, rascunho automático no
    IndexedDB, atalhos próprios (`⌥⇧…`) e aviso de navegador sem `exnref`. Falta: testar em Safari,
    Firefox e celular reais, service worker (offline), link de compartilhar, publicar o código-fonte.

Falta: conferir as cores padrão do Maple 6 (várias curvas, DEplot) e, se possível, as de
`shading` e `lightmodel` (um .mws do Maple 6 com esses gráficos traz as cores das curvas).

## Depois

- Exportar .mws; impressão/PDF; paleta de símbolos; ajuda `?comando`.
- ✅ `a[1] := 7` mostra `a[1] := 7`, e não a tabela inteira (também em listas e matrizes;
  2026-11-29). ✅ `a;` mostra só `a` quando é tabela e `print(a)` mostra `table([1 = 7])`
  (2026-12-02).
- ✅ `trapezoid`, `simpson` e as somas de Riemann com muitas partes e outras letras ficam
  indicadas, como no Maple: laços que somam e depois substituem terminam em ~1,5 min em vez de
  ~50 (2026-11-29).
- ✅ Memória corrompida pelo `ilaplace`/`dsolve` de sistemas do Giac (depois deles o `assign`
  podia não fazer nada até reiniciar o kernel), corrigida no build do Giac (2026-11-29).
- ✅ Tamanho da fonte da worksheet (A−/A+, 5 níveis) e saídas sem barra de rolagem horizontal
  (2026-11-29).
- ✅ `solve` com raízes complexas e cúbica pela fórmula de Cardano (2026-11-29). Falta: quártica
  geral e `RootOf` (hoje polinômios de grau ≥ 5 saem em ponto flutuante).
- ✅ Selecionar várias linhas de uma vez para apagar (com as saídas) ou copiar (2026-11-29):
  arrastar de uma linha a outra, clicar ou arrastar na margem (colchete ou `>`), Shift+clique e
  Shift+↑/↓; ⌫ apaga, ⌘Z desfaz, ⌘C copia as entradas, esc cancela. ⌘A seleciona a worksheet
  inteira, mesmo com o cursor numa entrada.
- ✅ Cálculo longo (2026-11-29): o rodapé mostra "Calculando…" com o tempo correndo, e as
  linhas de printf/print/lprint (e o resultado de cada instrução) aparecem durante o cálculo;
  interromper mantém o que já saiu
- ✅ Laço ou `if` terminado em `;` mostra o resultado de cada instrução do corpo, como no
  Maple (2026-11-30). Falta: `printlevel`
- ✅ `to n do`, `from a to b do`, `do … od` e `while` junto com `to`/`in` (2026-11-30)
- ✅ `` `if`(c, a, b) `` (2026-11-30)
- ✅ Pacote `orthopoly`: `G`, `H`, `L`, `P` (Legendre e Jacobi), `T`, `U` (2026-11-30)
- ✅ `infinity` como no Maple: integrais, limites e somas até o infinito (2026-11-30). Falta:
  gráficos com intervalo infinito
- ✅ Parênteses, colchetes e chaves sem par: o erro diz o que falta ou sobra (2026-11-30)
- ✅ "Sobre o Vieta" no menu do app, com versão, créditos e licença (2026-11-30)
- ✅ Tabelas de lembrança: `f(0) := 1` (base de recursão) e `conjugate(z) := w` guardam um valor
  para aqueles argumentos; só com nomes (`f(x) := x^2`) a instrução continua definindo a função
  (o Maple 6 guardaria na tabela) (2026-11-30). `option remember` e `forget` também existem
  (`compat/memo.ts`)
- ✅ "Limpar tudo" (barra e menu Editar): apaga a worksheet depois de perguntar Sim/Não; ⌘Z
  desfaz e o kernel não é reiniciado (2026-11-29).
- ✅ Abas como no Bloco de Notas, com um kernel por aba (D11, 2026-11-27): ⌘N nova, ⌘W fecha,
  ⌃Tab/⌃⇧Tab e ⌘1…⌘9 trocam, arrastar reordena, clique do meio fecha. ✅ O app nativo reabre os arquivos das abas da última sessão
  (`session.ts`, 2026-12-02; abas sem arquivo não voltam: ao sair o app pergunta); no navegador
  o rascunho automático faz isso. Não testado no app nativo compilado.
- ✅ Giac stable 2.1.0 compilado para WASM (D2, 2026-11-27; `docs/spike-giac-wasm.md`):
  - exceções capturadas e memória que cresce;
  - `caseval` avaliando por completo;
  - recursão funda dá erro;
  - `-Oz` (9,9 MB).

  Falta:
  - publicar o binário com SHA-256, para não compilar em cada máquina;
  - ✅ sistemas de EDO na forma do Maple (`{x'=…, y'=…}`), pelo shim, que os passa à forma
    matricial do Giac (2026-11-29): lineares, de 1ª ordem e de coeficientes constantes. Falta:
    ordem maior que 1 e sistemas acoplados cujas raízes o Giac não escreve (usar `numeric`).
  - ✅ `assign(sol)` define as funções (`u(t)`, `u(0)`), pelo shim, e `unassign('u','v','w')`
    aceita vários nomes de uma vez (2026-11-29). Falta: tabelas de lembrança (`u(0) := 1`).

## Windows e Store (desde 2026-12-13)

Levar o app ao Windows 10/11 e à Microsoft Store (pacote MSIX, como o Fourier).

Feito:
- ambiente e build no Windows (Giac compilado pelo MSYS2: `npm run setup:giac`);
- Ctrl no lugar de ⌘, caminhos com `\`, abrir por duplo clique (instância única e associações),
  rótulos dos atalhos, fontes da interface, scripts do `package.json` no PowerShell;
- `readdata`, e dois consertos no Giac (`..` e `#` dentro de textos);
- barra de menus no padrão Windows, com Ajuda (comandos, atalhos e Sobre próprio);
- fonte da worksheet até 200%;
- `scripts/msix.ps1`: pacote assinado para teste;
- licença GPL-3 (`LICENSE`), avisos de terceiros (`THIRD-PARTY-NOTICES.md`, `licenses/`), no
  repositório e dentro do pacote;
- ícone próprio do Windows, sem a margem e a sombra do macOS (`scripts/windows-icons.mjs`);
- identificador `io.github.marcopolomoreno.vieta` e versão 1.0.0;
- ficha da Store pronta para preencher (`docs/loja-microsoft.md`), política de privacidade
  (`docs/privacidade.md`), cinco capturas e o ícone do bloco (`docs/loja/`);
- matrizes e funções por partes com frações ganharam folga entre as linhas.

O `bundle.targets` segue só com `app` e `dmg`: no Windows quem empacota é o `scripts/msix.ps1`.

Falta:
- guardar junto do código o `giac_stable.tgz` usado (release no GitHub): o autor troca o arquivo
  quando publica um stable novo, e a GPL pede o fonte da versão distribuída;
- nome reservado no Partner Center (identidade do pacote): em 2026-12-14 "Vieta" apareceu como
  indisponível, falta escolher o nome da ficha;
- preencher o envio (classificação etária inclusive), sempre com a GPL nos termos de licença;
- o link do código-fonte precisa ser público e conter este código antes da publicação;
- conferir com teclado de verdade, em DPI 125% e com caminhos `\\servidor\...`;
- conferir o macOS (recompilar o Giac lá).

