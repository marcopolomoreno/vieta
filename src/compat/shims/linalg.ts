/**
 * Álgebra linear: `Matrix`/`Vector` e os pacotes `LinearAlgebra`, `linalg` e `VectorCalculus`.
 * No Giac, matriz é lista de listas (`matrix[[...]]` quando marcada como matriz); várias
 * funções devolvem a lista sem a marca, e o auxiliar `calc_mat` a recoloca para a saída sair
 * em forma de matriz, como no Maple. `vector` do Giac é um objeto gráfico: vetores viram listas.
 */
import { HELPER_PREFIX, type Shim } from './types';

const P = HELPER_PREFIX;

/** Devolve o resultado de `fn` marcado como matriz quando for lista de listas. */
const mat = (fn: string) => (args: string[]) => `${P}mat(${fn}(${args.join(',')}))`;
const rename = (maple: string, giac: string, examples: [string, string][] = [], pkg = 'LinearAlgebra'): Shim => ({ maple, giac, pkg, examples });

const DEFINE = `${P}mat := proc(m) if type(m)==DOM_LIST and size(m)>0 and type(m[1])==DOM_LIST then matrix(m) else m fi end proc;
  ${P}Matrix := proc(a, b, c) local r, k, f, i, j;
    if type(a)==DOM_INT then r := a; k := b; f := c else f := a; r := b; k := c fi;
    if type(f)==DOM_MAP then return matrix([seq([seq(f[i,j], j=1..k)], i=1..r)]) fi;
    if type(f)==DOM_LIST and size(f)>0 and type(f[1])==DOM_LIST then return matrix([seq([seq(f[i][j], j=1..k)], i=1..r)]) fi;
    if type(f)==DOM_LIST then return matrix(r, k, f) fi;
    if type(f)==DOM_FUNC then return matrix(r, k, f) fi;
    matrix([seq([seq(f, j=1..k)], i=1..r)]) end proc;
  ${P}Vector := proc(a, f) local i;
    if type(a)==DOM_LIST then return a fi;
    if type(f)==DOM_MAP then return [seq(f[i], i=1..a)] fi;
    if type(f)==DOM_FUNC then return [seq(f(i), i=1..a)] fi;
    if type(f)==DOM_LIST then return f fi;
    [seq(f, i=1..a)] end proc;
  ${P}jacobian := proc(F, v) local i; matrix([seq(grad(F[i], v), i=1..size(F))]) end proc`;

function matrixCall(args: string[]): string | null {
  switch (args.length) {
    case 1: return `${P}mat(${args[0]})`;
    case 2: return `matrix(${args[0]},${args[1]})`;
    case 3: return `${P}Matrix(${args.join(',')})`;
    default: return null; // opções (shape=..., datatype=...): ainda não
  }
}

function vectorCall(args: string[]): string | null {
  switch (args.length) {
    case 1: return /^\s*\[/.test(args[0]) ? args[0] : `${P}Vector(${args[0]},0)`;
    case 2: return `${P}Vector(${args[0]},${args[1]})`;
    default: return null;
  }
}

export const LINALG: Shim[] = [
  {
    maple: 'Matrix',
    call: matrixCall,
    define: DEFINE,
    examples: [
      ['Matrix([[1,2],[3,4]]);', 'matrix[[1,2],[3,4]]'],
      ['Matrix(2,3);', 'matrix[[0,0,0],[0,0,0]]'],
      ['Matrix(2,2,(i,j)->i+j);', 'matrix[[2,3],[3,4]]'],
      ['A[1,1]:=5: A[2,2]:=7: Matrix(A,2,2);', 'matrix[[5,0],[0,7]]'],
      ['A[1,1]:=5: n:=2: Matrix(n,2,A);', 'matrix[[5,0],[0,0]]'],
    ],
    note: 'opções como shape= e datatype= ainda não',
  },
  {
    maple: 'Vector',
    call: vectorCall,
    examples: [['Vector([1,2,3]);', '[1,2,3]'], ['Vector(3, i->i^2);', '[1,4,9]'], ['Vector(2);', '[0,0]']],
    note: 'vetor vira lista (sem distinção entre linha e coluna)',
  },
  { maple: 'vector', pkg: 'linalg', call: vectorCall, examples: [['vector([1,2]);', '[1,2]']] },

  // LinearAlgebra
  rename('Determinant', 'det', [['Determinant(Matrix([[1,2],[3,4]]));', '-2']]),
  rename('Transpose', 'transpose'),
  rename('Trace', 'trace'),
  rename('Rank', 'rank'),
  rename('DotProduct', 'dot', [['DotProduct(Vector([1,2]), Vector([3,4]));', '11']]),
  rename('CrossProduct', 'cross'),
  rename('IdentityMatrix', 'idn', [['IdentityMatrix(2);', 'matrix[[1,0],[0,1]]']]),
  rename('CharacteristicPolynomial', 'charpoly'),
  rename('LinearSolve', 'linsolve', [['LinearSolve(Matrix([[1,2],[3,4]]), Vector([1,2]));', '[0,1/2]']]),
  rename('RowDimension', 'rowdim'),
  rename('ColumnDimension', 'coldim'),
  { maple: 'MatrixInverse', pkg: 'LinearAlgebra', call: mat('inverse'), examples: [['MatrixInverse(Matrix([[2,0],[0,4]]));', 'matrix[[1/2,0],[0,1/4]]']] },
  { maple: 'DiagonalMatrix', pkg: 'LinearAlgebra', call: mat('diag'), examples: [['DiagonalMatrix([1,2]);', 'matrix[[1,0],[0,2]]']] },
  { maple: 'ReducedRowEchelonForm', pkg: 'LinearAlgebra', call: mat('rref'), examples: [['ReducedRowEchelonForm(Matrix([[1,2],[2,4]]));', 'matrix[[1,2],[0,0]]']] },
  { maple: 'ZeroMatrix', pkg: 'LinearAlgebra', call: (a) => (a.length === 1 ? `matrix(${a[0]},${a[0]})` : `matrix(${a.join(',')})`), examples: [['ZeroMatrix(2);', 'matrix[[0,0],[0,0]]']] },
  { maple: 'Eigenvalues', pkg: 'LinearAlgebra', call: (a) => `[eigenvals(${a.join(',')})]`, examples: [['Eigenvalues(Matrix([[2,0],[0,3]]));', '[2,3]']] },
  rename('Eigenvectors', 'eigenvects'),

  // linalg (Maple 6)
  { maple: 'inverse', pkg: 'linalg', call: mat('inverse'), examples: [['inverse(matrix(2,2,[2,0,0,4]));', 'matrix[[1/2,0],[0,1/4]]']] },
  { maple: 'augment', pkg: 'linalg', call: mat('augment'), examples: [['augment(matrix(2,1,[1,2]), matrix(2,1,[3,4]));', 'matrix[[1,3],[2,4]]']] },
  { maple: 'concat', pkg: 'linalg', call: mat('augment'), examples: [['concat(matrix(1,1,[1]), matrix(1,1,[2]));', 'matrix[[1,2]]']] },
  { maple: 'submatrix', pkg: 'linalg', call: mat('submatrix'), examples: [['submatrix(matrix(2,2,[1,2,3,4]), 1..2, 2..2);', 'matrix[[2],[4]]']] },
  { maple: 'gaussjord', pkg: 'linalg', call: mat('rref'), examples: [['gaussjord(matrix(2,2,[2,0,0,4]));', 'matrix[[1,0],[0,1]]']] },
  { maple: 'rref', pkg: 'linalg', call: mat('rref'), examples: [['rref(matrix(2,2,[1,2,2,4]));', 'matrix[[1,2],[0,0]]']] },
  {
    maple: 'stackmatrix',
    pkg: 'linalg',
    // empilhar linhas = juntar colunas das transpostas
    call: (a) => `${P}mat(transpose(augment(${a.map((m) => `transpose(${m})`).join(',')})))`,
    examples: [['stackmatrix(matrix(1,2,[1,2]), matrix(1,2,[3,4]));', 'matrix[[1,2],[3,4]]']],
  },
  rename('crossprod', 'cross', [], 'linalg'),
  rename('dotprod', 'dot', [], 'linalg'),
  rename('diverge', 'divergence', [], 'linalg'),
  { maple: 'jacobian', pkg: 'linalg', giac: `${P}jacobian`, examples: [['jacobian([x*y, x], [x, y]);', 'matrix[[y,x],[1,0]]']] },

  // VectorCalculus
  rename('Gradient', 'grad', [['Gradient(x^2*y, [x,y]);', '[2*x*y,x^2]']], 'VectorCalculus'),
  rename('Divergence', 'divergence', [], 'VectorCalculus'),
  rename('Curl', 'curl', [], 'VectorCalculus'),
  rename('Laplacian', 'laplacian', [], 'VectorCalculus'),
  { maple: 'Jacobian', pkg: 'VectorCalculus', giac: `${P}jacobian`, examples: [['Jacobian([x^2, y], [x, y]);', 'matrix[[2*x,0],[0,1]]']] },
];
