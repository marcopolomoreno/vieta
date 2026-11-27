import { describe, expect, it } from 'vitest';
import { compile } from '../../src/plot/compile';
import { niceTicks, tickLabel } from '../../src/render/plot2d';

describe('compilador de expressões do Giac', () => {
  it('calcula funções elementares e constantes', () => {
    const f = compile('sin(x)*exp(-x/2)+sqrt(2)*Pi', ['x'])!;
    expect(f(1)).toBeCloseTo(Math.sin(1) * Math.exp(-0.5) + Math.SQRT2 * Math.PI, 12);
  });

  it('respeita precedência e potências', () => {
    expect(compile('-x^2', ['x'])!(3)).toBe(-9);
    expect(compile('2^3^2', [])!()).toBe(512);
    expect(compile('x^-0.5', ['x'])!(4)).toBe(0.5);
  });

  it('valores não reais viram NaN (o gráfico interrompe o traço)', () => {
    expect(compile('sqrt(x)', ['x'])!(-1)).toBeNaN();
    expect(compile('x^(1/2)', ['x'])!(-4)).toBeNaN();
    expect(compile('x^3', ['x'])!(-2)).toBe(-8);
  });

  it('piecewise, comparações e funções de duas variáveis', () => {
    const f = compile('piecewise(0>x,-x,x^2)', ['x'])!;
    expect([f(-2), f(3)]).toEqual([2, 9]);
    expect(compile('x*y+arctan(y,x)', ['x', 'y'])!(1, 1)).toBeCloseTo(1 + Math.PI / 4, 12);
  });

  it('devolve null para o que não sabe calcular (vai para o Giac)', () => {
    expect(compile('f(x)', ['x'])).toBeNull();
    expect(compile('x+y', ['x'])).toBeNull();
    expect(compile('int(x,x)', ['x'])).toBeNull();
  });
});

describe('marcas dos eixos', () => {
  it('passos 1, 2, 5', () => {
    expect(niceTicks(0, 1, 5)).toEqual([0, 0.2, 0.4, 0.6000000000000001, 0.8, 1]);
    expect(niceTicks(-3, 3, 6)).toEqual([-3, -2, -1, 0, 1, 2, 3]);
  });
  it('rótulos sem zeros sobrando', () => {
    expect(tickLabel(0.6000000000000001, 0.2)).toBe('0.6');
    expect(tickLabel(1e-6, 1e-6)).toBe('1e-6');
    expect(tickLabel(1000, 500)).toBe('1000');
  });
});
