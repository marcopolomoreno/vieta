import { beforeAll, describe, expect, it } from 'vitest';
import { rewriteDitto } from '../../src/compat/history';
import { Engine } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

describe('rewriteDitto', () => {
  it('troca %, %% e %%% pelo histórico', () => {
    expect(rewriteDitto('%^2')).toBe('calc_unseq(calc_h1)^2');
    expect(rewriteDitto('%% + %%%')).toBe('calc_unseq(calc_h2) + calc_unseq(calc_h3)');
    expect(rewriteDitto('sol := %;')).toBe('sol := calc_unseq(calc_h1);');
  });

  it('evalf(%) aplica o evalf a cada elemento de uma sequência', () => {
    expect(rewriteDitto('evalf(%)')).toBe('calc_unseq(evalf(calc_h1))');
    expect(rewriteDitto('evalf( %% )')).toBe('calc_unseq(evalf(calc_h2))');
    expect(rewriteDitto('evalf(%, 5)')).toBe('evalf(calc_unseq(calc_h1), 5)');
  });

  it('não mexe em strings, comentários nem em %nome (operador inerte)', () => {
    expect(rewriteDitto('printf("%d\\n", %)')).toBe('printf("%d\\n", calc_unseq(calc_h1))');
    expect(rewriteDitto('x # 50%')).toBe('x # 50%');
    expect(rewriteDitto('%int(f(x), x)')).toBe('%int(f(x), x)');
  });
});

describe('histórico e simplificação automática (Giac real)', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(src).map((o) => ('text' in o ? o.text : o.kind));

  it('% é o último resultado não NULL, mesmo de atribuição ou instrução com :', () => {
    engine.evaluate('restart;');
    expect(texts('3/4: evalf(%);')).toEqual(['0.75']);
    expect(texts('b := 2: NULL; %;')).toEqual(['2']);
    expect(texts('3/4: evalf(%): b := 5: %%%;')).toEqual(['3/4']);
    expect(texts('1: 2: %%;')).toEqual(['1']);
  });

  it('evalf(%) de uma sequência', () => {
    expect(texts('solve(x^2=2, x); evalf(%);')).toEqual(['-sqrt(2),sqrt(2)', '-1.414213562,1.414213562']);
  });

  it('um resultado só não vira sequência de um elemento', () => {
    engine.evaluate('restart;');
    expect(texts('diff(sin(x)*x, x); int(%, x);')).toEqual(['sin(x)+x*cos(x)', 'x*sin(x)']);
    expect(texts('y^2: int(%, y); factor(%%);')).toEqual(['1/3*y^3', 'y^2']);
    expect(texts('y^2: r := %: int(r, y);')).toEqual(['1/3*y^3']);
    expect(texts('evalf(y^2): int(%, y);')).toEqual(['1/3*y^3']);
    expect(texts('[a, b]: %[2];')).toEqual(['b']);
    expect(texts('{a, b}: nops(%);')).toEqual(['2']);
  });

  it('% continua valendo para sequências e reavalia nomes atribuídos depois', () => {
    engine.evaluate('restart;');
    expect(texts('1, 2, 3: [%];')).toEqual(['[1,2,3]']);
    expect(texts('z^2: z := 3: %%;')).toEqual(['9']);
    expect(texts('NULL: [%];')).toEqual(['[9]']);
  });

  it('restart limpa o histórico', () => {
    expect(texts('7; restart; %;')).toEqual(['7']);
  });

  it('junta termos e fatores iguais, como o Maple', () => {
    engine.evaluate('restart;');
    expect(texts('a+a; q*q; 2*a+a-b; x^2-2*x+1;')).toEqual(['2*a', 'q^2', '3*a-b', 'x^2-2*x+1']);
    expect(texts('c := e+e;')).toEqual(['c := 2*e']);
    expect(texts('[a+a, {b*b}];')).toEqual(['[2*a,{b^2}]']);
  });
});
