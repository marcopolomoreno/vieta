/**
 * Funções da biblioteca do Maple (6 em diante) e dos pacotes mais usados em ensino e física.
 * Serve para separar, numa chamada aninhada, um comando do Maple (`Re(x)`, `trapezoid(f, x=a..b)`)
 * de uma função simbólica do usuário (`y(x)`, `R(dn,dn)`). Lista curada: acrescentar à vontade.
 */
const MAIN = `
abs add algsubs alias allvalues anames antisymm applyop arccos arccosh arccot arccoth arccsc arccsch arcsec
arcsech arcsin arcsinh arctan arctanh argument array assign assigned assume assuming asympt attributes
BesselI BesselJ BesselK BesselY Beta binomial ceil coeff coeffs collect combine conjugate content convert
cos cosh cot coth csc csch csgn D Diff diff Dirac denom degree det dilog Digits discont display divide
dsolve Ei eliminate entries erf erfc eval evala evalb evalc evalf evalhf evalm exp expand ExportMatrix
factor factorial fnormal floor frac fsolve GAMMA gcd genmatrix Heaviside hypergeom icontent identity ifactor
igcd ilcm Im ImportMatrix implicitdiff indets indices Int int integrate interface intersect invlaplace iquo
irem isolate isprime ithprime kernelopts laplace lcm lcoeff ldegree lhs Limit limit ln lnGAMMA log log10
lprint map map2 Matrix max member min minus mod modp mul nextprime nops norm normal not numer O op
order Pi piecewise plot plot3d pointto polar print printf Product product Psi quo radsimp rand Re readlib
rem remove residue restart RETURN rhs RootOf round rsolve scanf searchtext sec sech select seq series sign
signum simplify sin sinh solve sort sprintf sqrt subs subsop Sum sum surd table tan tanh taylor tcoeff
trunc type unapply unassign union value Vector whattype with writedata readdata Zeta
`;
const LINALG = `
add addcol addrow adjoint angle augment backsub band basis bezout blockmatrix charmat charpoly cholesky col
coldim colspace colspan companion concat cond copyinto crossprod curl definite delcols delrows det diag
diverge dotprod eigenvals eigenvalues eigenvectors eigenvects entermatrix equal exponential extend ffgausselim
fibonacci forwardsub frobenius gausselim gaussjord geneqns genmatrix grad GramSchmidt hadamard hermite hessian
hilbert htranspose ihermite indexfunc innerprod intbasis inverse ismith issimilar iszero jacobian jordan kernel
laplacian leastsqrs linsolve LUdecomp matadd matrix minor minpoly mulcol mulrow multiply norm normalize
nullspace orthog permanent pivot potential randmatrix randvector rank ratform references row rowdim rowspace
rowspan rref scalarmul singularvals smith stackmatrix submatrix subvector sumbasis swapcol swaprow sylvester
toeplitz trace transpose vandermonde vecpotent vectdim vector wronskian
`;
const LINEAR_ALGEBRA = `
Adjoint BackwardSubstitute BandMatrix Basis CharacteristicPolynomial ColumnSpace CompanionMatrix ConditionNumber
CrossProduct Determinant DiagonalMatrix Dimension DotProduct Eigenvalues Eigenvectors GaussianElimination
GenerateMatrix HermitianTranspose IdentityMatrix LinearSolve LUDecomposition MatrixInverse MatrixMatrixMultiply
Minor Norm NullSpace QRDecomposition RandomMatrix Rank ReducedRowEchelonForm RowSpace SubMatrix Trace Transpose
VectorNorm ZeroMatrix
`;
const PLOTS = `
animate animate3d arrow complexplot conformal contourplot contourplot3d coordplot densityplot display
fieldplot fieldplot3d gradplot implicitplot implicitplot3d inequal listdensityplot listplot listplot3d
loglogplot logplot matrixplot odeplot pointplot pointplot3d polarplot polygonplot polyhedraplot semilogplot
spacecurve sparsematrixplot surfdata textplot textplot3d tubeplot
`;
const STUDENT = `
D changevar completesquare distance equate extrema integrand intercept intparts isolate leftbox leftsum
makeproc middlebox middlesum midpoint powsubs rightbox rightsum showtangent simpson slope summand trapezoid
`;
const OTHER = `
DEplot dfieldplot phaseportrait odeadvisor Gradient Divergence Curl Laplacian Jacobian
`;

export const MAPLE_FUNCTIONS: ReadonlySet<string> = new Set(
  [MAIN, LINALG, LINEAR_ALGEBRA, PLOTS, STUDENT, OTHER].flatMap(words),
);

/** Pacotes do Maple e o que cada um exporta (para `with(pacote)` e `pacote[função]`). */
export const MAPLE_PACKAGES: ReadonlyMap<string, readonly string[]> = new Map([
  ['linalg', words(LINALG)],
  ['LinearAlgebra', words(LINEAR_ALGEBRA)],
  ['plots', words(PLOTS)],
  ['student', words(STUDENT)],
  ['VectorCalculus', ['Curl', 'Divergence', 'Gradient', 'Jacobian', 'Laplacian']],
  ['DEtools', ['DEplot', 'dfieldplot', 'odeadvisor', 'phaseportrait']],
  ['orthopoly', ['G', 'H', 'L', 'P', 'T', 'U']],
]);

function words(s: string): string[] {
  return s.split(/\s+/).filter(Boolean).sort((a, b) => a.localeCompare(b, 'en', { caseFirst: 'upper' }));
}
