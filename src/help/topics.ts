/**
 * Ajuda curta dos comandos mais usados, em português, para `?nome` (como o `?nome` do Maple, que
 * abre a página do comando). Escrita para o Vieta: descreve o que o app faz, não o Maple. Os
 * exemplos são rodados pelo teste `tests/unit/help.test.ts`: um que dê erro quebra a suíte.
 */
export interface HelpTopic {
  /** Nome do comando (maiúsculas e minúsculas contam, como no Maple). */
  name: string;
  /** Pacote que precisa de `with(pacote)` para valer sem prefixo. */
  pkg?: string;
  /** Uma linha: o que o comando faz. */
  summary: string;
  /** Formas de chamada. */
  syntax: string[];
  /** Entradas que funcionam (uma instrução cada). */
  examples: string[];
  /** Comandos parecidos. */
  see?: string[];
  /** Diferença conhecida em relação ao Maple ou aviso útil. */
  note?: string;
}

export const TOPICS: readonly HelpTopic[] = [
  // ---------------------------------------------------------------- cálculo
  {
    name: 'diff',
    summary: 'Deriva uma expressão (derivada parcial, de ordem n ou de várias variáveis).',
    syntax: ['diff(f, x)', 'diff(f, x, y)', 'diff(f, x$n)'],
    examples: ['diff(sin(x)*x^2, x);', 'diff(x^4, x$2);', 'diff(x^2*y^3, x, y);'],
    see: ['int', 'D', 'dsolve'],
  },
  {
    name: 'int',
    summary: 'Integral indefinida ou definida (a forma inerte é Int, que só mostra a integral).',
    syntax: ['int(f, x)', 'int(f, x=a..b)'],
    examples: ['int(x^2, x);', 'int(sin(x), x=0..Pi);', 'Int(x^2, x=-2..3);', 'value(Int(x^2, x=-2..3));'],
    see: ['Int', 'diff', 'evalf', 'value'],
  },
  {
    name: 'Int',
    summary: 'Integral inerte: aparece como símbolo ∫ sem ser calculada. `value` ou `evalf` calculam.',
    syntax: ['Int(f, x=a..b)'],
    examples: ['Int(x^2, x=0..1);', 'value(%);'],
    see: ['int', 'value'],
  },
  {
    name: 'sum',
    summary: 'Soma de uma expressão sobre um índice (Sum é a forma inerte).',
    syntax: ['sum(f, k=a..b)', 'sum(f, k=a..infinity)'],
    examples: ['sum(k^2, k=1..10);', 'sum(1/k^2, k=1..infinity);'],
    see: ['add', 'product', 'Sum'],
  },
  {
    name: 'product',
    summary: 'Produto de uma expressão sobre um índice (Product é a forma inerte).',
    syntax: ['product(f, k=a..b)'],
    examples: ['product(k, k=1..5);'],
    see: ['mul', 'sum'],
  },
  {
    name: 'limit',
    summary: 'Limite de uma expressão; `left` e `right` pedem o limite lateral.',
    syntax: ['limit(f, x=a)', 'limit(f, x=a, right)', 'limit(f, x=infinity)'],
    examples: ['limit(sin(x)/x, x=0);', 'limit(1/x, x=0, right);', 'limit((1+1/n)^n, n=infinity);'],
    see: ['series', 'diff'],
  },
  {
    name: 'series',
    summary: 'Série de potências de uma expressão em torno de um ponto, até a ordem pedida (O(...) marca o resto).',
    syntax: ['series(f, x=a, n)'],
    examples: ['series(sin(x), x=0, 6);', 'series(exp(x), x=0, 4);'],
    see: ['taylor', 'convert'],
  },
  {
    name: 'taylor',
    summary: 'Série de Taylor de uma expressão em torno de um ponto.',
    syntax: ['taylor(f, x=a, n)'],
    examples: ['taylor(cos(x), x=0, 6);'],
    see: ['series'],
  },
  // ---------------------------------------------------------------- equações
  {
    name: 'solve',
    summary: 'Resolve equações e sistemas de forma exata.',
    syntax: ['solve(eq, x)', 'solve({eq1, eq2}, {x, y})'],
    examples: ['solve(x^2 - 5*x + 6 = 0, x);', 'solve({x + y = 3, x - y = 1}, {x, y});'],
    see: ['fsolve', 'dsolve', 'linsolve'],
  },
  {
    name: 'fsolve',
    summary: 'Resolve numericamente (um intervalo escolhe a raiz).',
    syntax: ['fsolve(eq, x)', 'fsolve(eq, x=a..b)'],
    examples: ['fsolve(cos(x) = x, x);', 'fsolve(x^3 - 2*x - 5 = 0, x=2..3);'],
    see: ['solve'],
  },
  {
    name: 'dsolve',
    summary: 'Resolve equações diferenciais ordinárias; com `numeric` devolve um procedimento para `odeplot`.',
    syntax: ['dsolve(eq, y(x))', 'dsolve({eq, y(0)=a}, y(x))', 'dsolve({eq, y(0)=a}, y(x), numeric)'],
    examples: ["dsolve(diff(y(x), x) = y(x), y(x));", "dsolve({diff(y(x), x) = y(x), y(0) = 2}, y(x));"],
    see: ['odeplot', 'solve'],
  },
  {
    name: 'linsolve',
    summary: 'Resolve um sistema linear dado por uma matriz e um vetor.',
    syntax: ['linsolve(A, b)'],
    examples: ['linsolve(Matrix([[1, 2], [3, 4]]), Vector([5, 6]));'],
    see: ['solve', 'Matrix'],
  },
  // ---------------------------------------------------------------- álgebra
  {
    name: 'expand',
    summary: 'Expande produtos e potências.',
    syntax: ['expand(e)'],
    examples: ['expand((x + 1)^3);', 'expand((x + y)^2);'],
    see: ['factor', 'collect', 'simplify'],
  },
  {
    name: 'factor',
    summary: 'Fatora um polinômio (para números inteiros, use ifactor).',
    syntax: ['factor(p)'],
    examples: ['factor(x^2 - 1);', 'factor(x^3 - x);'],
    see: ['expand', 'normal', 'ifactor'],
  },
  {
    name: 'ifactor',
    summary: 'Fatora um número inteiro em primos.',
    syntax: ['ifactor(n)'],
    examples: ['ifactor(360);'],
    see: ['factor'],
  },
  {
    name: 'simplify',
    summary: 'Simplifica uma expressão.',
    syntax: ['simplify(e)'],
    examples: ['simplify(sin(x)^2 + cos(x)^2);', 'simplify((x^2 - 1)/(x - 1));'],
    see: ['normal', 'expand', 'combine'],
  },
  {
    name: 'normal',
    summary: 'Põe uma expressão racional na forma numerador/denominador reduzida.',
    syntax: ['normal(e)'],
    examples: ['normal(1/x + 1/(x + 1));'],
    see: ['simplify', 'factor'],
  },
  {
    name: 'collect',
    summary: 'Agrupa uma expressão pelas potências de uma variável.',
    syntax: ['collect(e, x)'],
    examples: ['collect(x*y + x*z + y, x);'],
    see: ['expand', 'coeff'],
  },
  {
    name: 'coeff',
    summary: 'Coeficiente de uma potência de x num polinômio.',
    syntax: ['coeff(p, x, n)'],
    examples: ['coeff(3*x^2 + 5*x + 7, x, 2);'],
    see: ['degree', 'collect'],
  },
  {
    name: 'degree',
    summary: 'Grau de um polinômio em x.',
    syntax: ['degree(p, x)'],
    examples: ['degree(x^5 + 2*x, x);'],
    see: ['coeff'],
  },
  {
    name: 'subs',
    summary: 'Substitui valores ou expressões numa expressão.',
    syntax: ['subs(x=a, e)', 'subs({x=a, y=b}, e)'],
    examples: ['subs(x=2, x^2 + 1);', 'subs({x=1, y=2}, x + y);'],
    see: ['eval', 'assign'],
  },
  {
    name: 'convert',
    summary: 'Converte uma expressão para outra forma (`parfrac`, `exp`, `trig`, `radians`…).',
    syntax: ['convert(e, forma)'],
    examples: ['convert(1/(x*(x+1)), parfrac, x);', 'convert(sin(x), exp);'],
    see: ['simplify', 'series'],
  },
  {
    name: 'evalf',
    summary: 'Valor numérico. `evalf[n]` ou o segundo argumento escolhem os algarismos (padrão 10).',
    syntax: ['evalf(e)', 'evalf(e, n)', 'evalf[n](e)'],
    examples: ['evalf(Pi);', 'evalf(sqrt(2), 20);', 'evalf[5](1/3);'],
    see: ['Digits', 'value'],
  },
  {
    name: 'value',
    summary: 'Calcula a forma inerte (Int, Sum, Product, Limit…).',
    syntax: ['value(e)'],
    examples: ['value(Sum(k, k=1..100));'],
    see: ['Int', 'Sum'],
  },
  // ---------------------------------------------------------------- estruturas
  {
    name: 'seq',
    summary: 'Sequência de valores de uma expressão sobre um índice.',
    syntax: ['seq(f, i=a..b)', 'seq(f, i in lista)'],
    examples: ['seq(i^2, i=1..5);', '[seq(2*i, i=1..4)];'],
    see: ['add', 'map'],
  },
  {
    name: 'add',
    summary: 'Soma os termos de uma sequência (como `sum`, mas só soma valores já conhecidos).',
    syntax: ['add(f, i=a..b)', 'add(lista)'],
    examples: ['add(i^2, i=1..5);'],
    see: ['sum', 'mul', 'seq'],
  },
  {
    name: 'mul',
    summary: 'Multiplica os termos de uma sequência.',
    syntax: ['mul(f, i=a..b)'],
    examples: ['mul(i, i=1..5);'],
    see: ['product', 'add'],
  },
  {
    name: 'map',
    summary: 'Aplica uma função a cada elemento de uma lista, conjunto ou matriz.',
    syntax: ['map(f, lista)'],
    examples: ['map(x -> x^2, [1, 2, 3]);', 'map(sin, [0, Pi/2]);'],
    see: ['seq', 'select'],
  },
  {
    name: 'select',
    summary: 'Escolhe os elementos que passam num teste.',
    syntax: ['select(teste, lista)'],
    examples: ['select(type, [1, 2.5, 3, x], integer);', 'select(x -> x > 2, [1, 2, 3, 4]);'],
    see: ['remove', 'type'],
  },
  {
    name: 'remove',
    summary: 'Tira os elementos que passam num teste.',
    syntax: ['remove(teste, lista)'],
    examples: ['remove(x -> x > 2, [1, 2, 3, 4]);'],
    see: ['select'],
  },
  {
    name: 'nops',
    summary: 'Quantidade de operandos de uma expressão ou elementos de uma lista.',
    syntax: ['nops(e)'],
    examples: ['nops([a, b, c]);'],
    see: ['op'],
  },
  {
    name: 'op',
    summary: 'Operandos de uma expressão: `op(n, e)` o n-ésimo, `op(e)` todos.',
    syntax: ['op(e)', 'op(n, e)'],
    examples: ['op([a, b, c]);', 'op(2, [a, b, c]);', 'op(0, a*b);'],
    see: ['nops'],
  },
  {
    name: 'sort',
    summary: 'Ordena uma lista ou um polinômio.',
    syntax: ['sort(lista)', 'sort(p, x)'],
    examples: ['sort([3, 1, 2]);'],
  },
  {
    name: 'type',
    summary: 'Testa o tipo de uma expressão (integer, rational, float, list, set, polynom…).',
    syntax: ['type(e, tipo)'],
    examples: ['type(3, integer);', 'type([1, 2], list);', 'type(x^2 + 1, polynom);'],
    see: ['whattype', 'select'],
  },
  {
    name: 'whattype',
    summary: 'Diz o tipo de uma expressão.',
    syntax: ['whattype(e)'],
    examples: ['whattype(3/4);'],
    see: ['type'],
  },
  // ---------------------------------------------------------------- atribuição e sessão
  {
    name: 'assign',
    summary: 'Atribui valores a nomes a partir de equações (útil depois de `solve`).',
    syntax: ['assign(x = 2)', 'assign({x = 1, y = 2})'],
    examples: ['sol := solve({x + y = 3, x - y = 1}, {x, y});', 'assign(sol); x, y;'],
    see: ['unassign', 'subs'],
  },
  {
    name: 'unassign',
    summary: 'Desfaz a atribuição de um nome (também `x := \'x\'`).',
    syntax: ["unassign('x')"],
    examples: ["x := 5;", "unassign('x');", 'x;'],
    see: ['restart', 'assign'],
  },
  {
    name: 'restart',
    summary: 'Esquece tudo o que a sessão calculou (nomes, hipóteses, pacotes carregados).',
    syntax: ['restart'],
    examples: ['restart;'],
    note: 'No Vieta cada aba tem a sua sessão: o restart vale só para ela.',
  },
  {
    name: 'with',
    summary: 'Carrega um pacote: seus comandos passam a valer sem o prefixo.',
    syntax: ['with(pacote)'],
    examples: ['with(plots):', 'with(student):'],
    note: 'Pacotes disponíveis: plots, student, linalg, LinearAlgebra, orthopoly e outros em parte.',
  },
  {
    name: 'assume',
    summary: 'Declara uma hipótese sobre um nome (por exemplo, a > 0), que vale nas contas seguintes.',
    syntax: ['assume(a > 0)', 'assume(n, integer)'],
    examples: ['assume(a > 0): sqrt(a^2);'],
    see: ['about', 'assuming'],
  },
  {
    name: 'about',
    summary: 'Mostra as hipóteses feitas sobre um nome.',
    syntax: ['about(a)'],
    examples: ['assume(a > 0): about(a);'],
    see: ['assume'],
  },
  {
    name: 'printf',
    summary: 'Imprime com formato (`%d`, `%f`, `%a`, `%s`, `\\n`), sem o resultado da instrução.',
    syntax: ['printf(formato, valores…)'],
    examples: ['printf("%d ao quadrado é %d\\n", 3, 9);', 'printf("%.3f\\n", evalf(Pi));'],
    see: ['print'],
  },
  {
    name: 'print',
    summary: 'Mostra valores como saída própria, sem atribuir nada.',
    syntax: ['print(valores…)'],
    examples: ['print(x^2, 3);'],
    see: ['printf'],
  },
  // ---------------------------------------------------------------- álgebra linear
  {
    name: 'Matrix',
    summary: 'Cria uma matriz a partir de uma lista de linhas.',
    syntax: ['Matrix([[a, b], [c, d]])'],
    examples: ['A := Matrix([[1, 2], [3, 4]]);', 'A^2;'],
    see: ['Vector', 'det', 'inverse'],
  },
  {
    name: 'Vector',
    summary: 'Cria um vetor coluna.',
    syntax: ['Vector([a, b, c])'],
    examples: ['Vector([1, 2, 3]);'],
    see: ['Matrix'],
  },
  {
    name: 'det',
    summary: 'Determinante de uma matriz quadrada.',
    syntax: ['det(A)'],
    examples: ['det(Matrix([[1, 2], [3, 4]]));'],
    see: ['inverse', 'Matrix'],
  },
  {
    name: 'inverse',
    summary: 'Inversa de uma matriz quadrada.',
    syntax: ['inverse(A)'],
    examples: ['inverse(Matrix([[1, 2], [3, 4]]));'],
    see: ['det', 'linsolve'],
  },
  {
    name: 'transpose',
    summary: 'Transposta de uma matriz.',
    syntax: ['transpose(A)'],
    examples: ['transpose(Matrix([[1, 2], [3, 4]]));'],
    see: ['Matrix'],
  },
  {
    name: 'Eigenvalues',
    summary: 'Autovalores de uma matriz quadrada.',
    syntax: ['Eigenvalues(A)'],
    examples: ['Eigenvalues(Matrix([[2, 0], [0, 3]]));'],
    see: ['Matrix', 'det'],
  },
  // ---------------------------------------------------------------- gráficos
  {
    name: 'plot',
    summary: 'Gráfico 2D de uma ou mais funções, curvas paramétricas ou listas de pontos.',
    syntax: ['plot(f, x=a..b)', 'plot([f, g], x=a..b)', 'plot(f, x=a..b, y=c..d, opções)'],
    examples: ['plot(sin(x), x=-Pi..Pi);', 'plot([sin(x), cos(x)], x=0..2*Pi, color=[red, blue]);', 'plot(x^2, x=-2..2, scaling=constrained);'],
    see: ['plot3d', 'implicitplot', 'display'],
    note: 'Opções: color, thickness, linestyle, title, labels, scaling=constrained (escala 1:1), view, axes. Arrastar no gráfico dá zoom; o botão direito tem "Escala 1:1".',
  },
  {
    name: 'plot3d',
    summary: 'Gráfico 3D de uma superfície z = f(x, y); gira com o mouse.',
    syntax: ['plot3d(f, x=a..b, y=c..d)'],
    examples: ['plot3d(sin(x)*cos(y), x=-Pi..Pi, y=-Pi..Pi);'],
    see: ['plot', 'implicitplot3d'],
  },
  {
    name: 'implicitplot',
    pkg: 'plots',
    summary: 'Gráfico 2D de uma curva dada por uma equação F(x, y) = 0.',
    syntax: ['implicitplot(eq, x=a..b, y=c..d)'],
    examples: ['implicitplot(x^2 + y^2 = 1, x=-2..2, y=-2..2, scaling=constrained);'],
    see: ['plot', 'contourplot'],
  },
  {
    name: 'display',
    pkg: 'plots',
    summary: 'Junta vários gráficos num só.',
    syntax: ['display([g1, g2, …])'],
    examples: ['with(plots): display([plot(x, x=0..1), plot(x^2, x=0..1)]);'],
    see: ['plot'],
  },
  {
    name: 'odeplot',
    pkg: 'plots',
    summary: 'Gráfico da solução numérica de uma EDO (`dsolve(..., numeric)`).',
    syntax: ['odeplot(sol, [t, y(t)], a..b)'],
    examples: ["with(plots): s := dsolve({diff(y(t), t) = -y(t), y(0) = 1}, y(t), numeric): odeplot(s, [t, y(t)], 0..3);"],
    see: ['dsolve', 'plot'],
  },
];
