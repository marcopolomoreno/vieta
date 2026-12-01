Vamos continuar o desenvolvimento do Vieta, o app de macOS em
`/Users/marcopolo/Documents/Projetos/maple` (worksheet de álgebra simbólica no estilo clássico;
Tauri 2 + TypeScript/Vite; Giac 2.1 em WASM). Antes de tudo, leia `CLAUDE.md` (arquitetura,
decisões, convenções e armadilhas) e `docs/ROADMAP.md`.

## Regras

- Responda em português. Documentação e commits em português; identificadores no código em inglês.
- Nunca use o nome, o logo ou os ícones do Maple em nada visível ao usuário.
- Commits pequenos, um assunto por commit, com testes para o parser e para os shims. Todo commit
  termina com: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Mudar D2, D5, D8 ou D9 é decisão grande: pergunte antes.
- Priorize tempo de abertura baixo e pouca memória; meça antes de aceitar uma dependência nova.
- `tests/corpus/`, `tests/arquivos-mws/` e `reports/` são arquivos meus e ficam fora do git.
- Posso estar com o Vieta aberto e trabalho sem salvar. Nunca feche essa instância nem mande
  teclas para ela. Para testar no app nativo, copie o `.app` para o scratchpad, abra com
  `open -n` e confira o pid da janela da frente antes de cada tecla ou clique.
- Para o visual, use o navegador embutido com a configuração `vieta-vite` do
  `.claude/launch.json`. Lá o arrasto simulado não dispara pointer events; mande os eventos
  por JavaScript.

## Estado em 30/11/2026

- Branch `main`; fora este arquivo, nada por commitar. 4 commits ainda não foram enviados ao
  `origin` (só envie se eu pedir).
- 639 testes passando. `.app` e `.dmg` em `src-tauri/target/release/bundle/`, com tudo.
- Feito nas últimas sessões: seleção de várias linhas e ⌘A; "Limpar tudo"; sistemas no
  `dsolve` e `assign`/`unassign`; ícone novo; coordenadas só sobre as curvas; somas do
  `student` rápidas; correção de memória no `ilaplace` do Giac; "Calculando…" com tempo
  correndo e saída linha a linha; resultados dentro de laços e `if`; formas de laço e
  `` `if`(…) ``; pacote `orthopoly`; `infinity`; erro de parênteses sem par; "Sobre o Vieta" e
  menus em português.

## Como verificar

- `npm test` leva uns 3 s; se demorar, alguma chamada ao Giac entrou em laço.
  `npx tsc --noEmit -p .` confere os tipos.
- Sondagens em Node: um `scripts/_nome.mts` temporário (fora do git), rodado com
  `perl -e 'alarm 60; exec @ARGV' node --import tsx scripts/_nome.mts < /dev/null`.
  Escreva com `process.stdout.write` (o `console.log` interpreta o `%g` das entradas).
  Apague o que criar; os `scripts/_a.mts` … `_z.mts` antigos não são seus.
- Regressão do corpus, ao mexer no kernel ou na compatibilidade (referências de 30/11, fora
  do git; mantenha esses quatro arquivos `_dump`, `_diffjson` e `_base-*`):
  `node --import tsx scripts/_dump.mts "$PWD" tests/corpus <scratchpad>/novo.jsonl`
  `python3 -I scripts/_diffjson.py scripts/_base-corpus.jsonl <scratchpad>/novo.jsonl`
  O apêndice da tese roda à parte, em segundo plano (cerca de 2 min): acrescente
  `tese-apendiceD-original.cws` como último argumento do `_dump` e compare com
  `scripts/_base-tese.jsonl`.
- Antes de compilar, rode `pgrep -fl 'MacOS/vieta'`. Com um Vieta aberto, não compile: peça
  para eu fechar. Build: `npx tauri build --bundles app,dmg`.
- Menus e painel Sobre nativos: confira na cópia com `osascript` (System Events), pelo pid.
  Com a cópia em segundo plano o painel Sobre não abre.

## Pendências conhecidas (não comece sem eu pedir)

- O item de menu "Exigir ; ou : no fim (como no Maple 6)" cita o Maple; foi sugerido trocar
  por "(como nas worksheets clássicas)" e ainda não respondi.
- Os commits citam o Opus mesmo quando o trabalho é de outro modelo; vale a regra acima até eu
  dizer outra coisa.
- A mensagem de parênteses sem par está em inglês, como os outros erros do kernel.
- `infinity`: integral com parâmetro de sinal desconhecido dá `undefined` (com `assume` sai);
  gráficos com intervalo infinito não funcionam; `1/0` mostra `undefined` em vez de erro.
- `orthopoly`: `diff(P(k,x),x)` com `k` simbólico sai ilegível; o apelido `Q := P` não funciona.
- `printlevel` não é lido; laço ou `if` com corpo vazio dá erro de sintaxe.
- Do roteiro: quártica geral e `RootOf`; reabrir as abas da última sessão; Fase 4 (cores
  padrão, `shading` no 3D, `contourplot3d`, `tubeplot`, `implicitplot3d`, eventos no `dsolve`
  numérico); Fase 3 (`conjugate(x) := …`, `sprintf`, aspas de não-avaliação, `assume`/`about`);
  `dsolve` de sistemas de ordem maior que 1; publicar o binário do Giac com SHA-256.

## Agora

Confira o estado (`git status` e `npm test`), resuma em poucas linhas e faça a tarefa abaixo.
Se ela estiver em branco, espere eu dizer qual é.

Tarefa:
