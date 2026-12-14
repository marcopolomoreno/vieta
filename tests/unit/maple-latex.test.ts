import katex from 'katex';
import { describe, expect, it } from 'vitest';
import { giacToLatex } from '../../src/render/maple-latex';

/** Casos reais de saída do Giac 1.9 (maple_mode) → LaTeX esperado. */
const CASES: [string, string][] = [
  ['2*cos(x)*sin(x)', '2\\,\\mathrm{cos}\\left(x\\right)\\,\\mathrm{sin}\\left(x\\right)'],
  ['atan(x)', '\\mathrm{arctan}\\left(x\\right)'],
  ['-sqrt(2),sqrt(2)', '-\\sqrt{2},\\allowbreak\\,\\sqrt{2}'],
  ['3/4', '\\frac{3}{4}'],
  ['exp(1)', 'e'],
  ['exp(x)', 'e^{x}'],
  ['x^(1/2)', '\\sqrt{x}'],
  ['x^(1/3)', '{x}^{1/3}'],
  ['1/x^2', '\\frac{1}{{x}^{2}}'],
  ['sin(x)^2', '{\\mathrm{sin}\\left(x\\right)}^{2}'],
  ['(a+b)^2', '{\\left(a+b\\right)}^{2}'],
  ['(-1)^n', '{\\left(-1\\right)}^{n}'],
  ['a^(b^c)', '{a}^{{b}^{c}}'],
  ['x-y+z', 'x-y+z'],
  ['x-(y-z)', 'x-\\left(y-z\\right)'],
  ['-x-1', '-x-1'],
  ['-5*y', '-5\\,y'],
  ['x*y/z', '\\frac{x\\,y}{z}'],
  ['3+4*I', '3+4\\,I'],
  ['I*sqrt(2)', 'I\\,\\sqrt{2}'],
  ['Pi^2/6', '\\frac{{\\pi}^{2}}{6}'],
  ['infinity', '\\infty'],
  ['-infinity', '-\\infty'],
  ['0.333333333333', '.333333333333'],
  ['2.5', '2.5'],
  ['1.5e-10', '.15\\,10^{-9}'],
  ['1.41421356237e+20', '.141421356237\\,10^{21}'],
  ['1e+100', '.1\\,10^{101}'],
  ['n!', 'n!'],
  ['(n+1)!', '\\left(n+1\\right)!'],
  ['1 .. 5', '1\\,..\\,5'],
  ['[x=2,y=1]', '\\left[x=2,\\,y=1\\right]'],
  ['{1,2,3}', '\\left\\{1,\\,2,\\,3\\right\\}'],
  ['y>=x', 'y\\geq x'],
  ['a[1,2]', '{a}_{1,\\,2}'],
  ['abs(x)', '\\left|x\\right|'],
  ['ln(x)+ln(x)/ln(10)', '\\mathrm{ln}\\left(x\\right)+\\frac{\\mathrm{ln}\\left(x\\right)}{\\mathrm{ln}\\left(10\\right)}'],
  ['1+x+1/2*x^2+x^3*order_size(x)', '1+x+\\frac{1}{2}\\,{x}^{2}+\\mathrm{O}\\left({x}^{3}\\right)'],
  ['integrate(f(x),x=(0 .. 1))', '\\int_{0}^{1}f\\left(x\\right)\\,dx'],
  ['integrate(sin(x),x)', '\\int \\mathrm{sin}\\left(x\\right)\\,dx'],
  ['sum(1/k^2,k=(1 .. n))', '\\sum_{k=1}^{n}\\frac{1}{{k}^{2}}'],
  ['Limit(sin(x)/x,x=0)', '\\lim_{x\\to 0}\\frac{\\mathrm{sin}\\left(x\\right)}{x}'],
  ['diff(f(x),x)', '\\frac{\\partial}{\\partial x}f\\left(x\\right)'],
  ['diff(y(x),x,2)', '\\frac{\\partial^{2}}{\\partial x^{2}}y\\left(x\\right)'],
  ['matrix[[1,2],[3,4]]', '\\left[\\begin{array}{cc}1 & 2 \\\\ 3 & 4\\end{array}\\right]'],
  ['(x)->x^2+1', 'x\\rightarrow {x}^{2}+1'],
  // com frações, as linhas ganham folga para não encostar uma na outra
  ['matrix[[1/2,0],[0,1]]', '\\left[\\begin{array}{cc}\\frac{1}{2} & 0 \\\\[0.5em] 0 & 1\\end{array}\\right]'],
  ['"hello"', '\\text{"hello"}'],
  ['"a""b"', '\\text{"a"b"}'],
  ['((not(a)) and b) or c', '\\mathbf{not}\\ a \\mathbf{and} b \\mathbf{or} c'],
  ['function_diff(f)', '\\mathrm{D}\\left(f\\right)'],
  ['alpha+beta', '\\alpha+\\beta'],
  ['c_0*exp(x)', '\\mathit{c\\_0}\\,e^{x}'],
  ['-Psi(n+1,1)+Pi^2/6', '-\\Psi\\left(n+1,\\,1\\right)+\\frac{{\\pi}^{2}}{6}'],
  ['(f(x))(y)', 'f\\left(x\\right)\\left(y\\right)'],
  ['true', '\\mathit{true}'],
  // complexos como no Maple: parte real primeiro, coeficiente antes do I
  ['5*I/2*sqrt(15)+5/2', '\\frac{5}{2}+\\frac{5}{2}\\,I\\,\\sqrt{15}'],
  ['(-5*I)/2*sqrt(15)+5/2', '\\frac{5}{2}-\\frac{5}{2}\\,I\\,\\sqrt{15}'],
  ['-2*I+1', '1-2\\,I'],
  // soma de número e radical: o número primeiro (2 - √3); com Pi ou incógnita, a ordem do Giac
  ['-sqrt(3)+2', '2-\\sqrt{3}'],
  ['2*Pi+1', '2\\,\\pi+1'],
  ['I,-I', 'I,\\allowbreak\\,-I'],
  // lista longa no nível de fora: colchetes simples, quebra depois das vírgulas
  [`[${Array.from({ length: 30 }, (_, k) => `nome${k}`).join(',')}]`, `\\lbrack ${Array.from({ length: 30 }, (_, k) => `\\mathit{nome${k}}`).join(',\\allowbreak\\,')}\\rbrack`],
];

describe('giacToLatex', () => {
  it.each(CASES)('%s', (giac, latex) => {
    expect(giacToLatex(giac)).toBe(latex);
  });

  it.each(CASES)('KaTeX aceita: %s', (giac) => {
    expect(() => katex.renderToString(giacToLatex(giac), { throwOnError: true })).not.toThrow();
  });

  it('quebra inteiros muito longos', () => {
    const big = '9'.repeat(120);
    expect(giacToLatex(big)).toContain('\\allowbreak');
  });

  it('quebra floats longos a cada 10 caracteres e mostra 2.0 como 2.', () => {
    expect(giacToLatex('3.14159265358979323846264338327950')).toBe(
      '3.14159265\\allowbreak 3589793238\\allowbreak 4626433832\\allowbreak 7950',
    );
    expect(giacToLatex('3.141592654')).toBe('3.141592654');
    expect(giacToLatex('2.0*a')).toBe('2.\\,a');
  });

  describe('ordem dos fatores pela primeira aparição dos nomes', () => {
    const order = ['m', 'g', 'h1', 'mu', 'y', 'x', 'r'];
    const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : undefined);
    const ord = (giac: string) => giacToLatex(giac, rank);

    it('ordena os nomes de um produto', () => {
      expect(ord('g*h1*m')).toBe('m\\,g\\,\\mathit{h1}');
      expect(ord('x*y')).toBe('y\\,x');
    });
    it('vale em cada produto de uma soma, no numerador e no denominador', () => {
      expect(ord('g*m+x*y')).toBe('m\\,g+y\\,x');
      expect(ord('(g*m)/(y*mu)')).toBe('\\frac{m\\,g}{\\mu\\,y}');
    });
    it('potências e índices contam pelo nome', () => {
      expect(ord('x^2*y')).toBe('y\\,{x}^{2}');
      expect(ord('r[2]*r[1]*m')).toBe('m\\,{r}_{2}\\,{r}_{1}');
    });
    it('o coeficiente e o que não é nome ficam onde o Giac pôs', () => {
      expect(ord('2*g*sin(m)*mu')).toBe('2\\,g\\,\\mathrm{sin}\\left(m\\right)\\,\\mu');
      expect(ord('2*mu*sin(g)*m')).toBe('2\\,m\\,\\mathrm{sin}\\left(g\\right)\\,\\mu');
      expect(ord('(a+b)*x*y')).toBe('\\left(a+b\\right)\\,y\\,x');
    });
    it('nome nunca visto não se mexe', () => {
      expect(ord('z*m*a')).toBe('z\\,m\\,a');
      expect(ord('b*x*a*y')).toBe('b\\,y\\,a\\,x');
    });
    it('sem ordem, nada muda', () => {
      expect(giacToLatex('g*h1*m')).toBe('g\\,\\mathit{h1}\\,m');
    });
  });

  it('rejeita o que não entende', () => {
    expect(() => giacToLatex('proc(x) x end')).toThrow();
    expect(() => giacToLatex('x +* ')).toThrow();
  });
});
