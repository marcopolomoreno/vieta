import { beforeAll, describe, expect, it } from 'vitest';
import { isFactorization, isQuoted, rewriteDitto, selfUnassigned } from '../../src/compat/history';
import { showFactors } from '../../src/render/factors';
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

describe('aspas de não-avaliação', () => {
  it('contam quando chegam ao resultado, não dentro de chamadas e índices', () => {
    for (const code of ["'x'", "y := 'x'", "'a' + a", "['a', 'b']", "{'a'}", "('a')", "a, b := 'c', d", "if c then 'a' fi"])
      expect(isQuoted(code)).toBe(true);
    for (const code of ["sum('k', 'k'=1..3)", "rho['a'] + 1", "calc_ix(rho,\"rho\",['a'])", "plot(f, 'x'=0..1)", 'x + 1', '"it\'s"'])
      expect(isQuoted(code)).toBe(false);
  });

  it('reconhece x := \'x\', que desatribui', () => {
    expect(selfUnassigned("x := 'x'")).toEqual(['x']);
    expect(selfUnassigned("a, b := 'a', 'b'")).toEqual(['a', 'b']);
    for (const code of ["x := 'y'", "x := 'x' + 1", "a, b := 'b', 'a'", "x := x", "a[1] := 'a'", "x = 'x'", "x := 'x', 'y'"])
      expect(selfUnassigned(code)).toBeNull();
  });
});

describe('ifactor', () => {
  it('só quando a instrução é o próprio ifactor', () => {
    for (const code of ['ifactor(360)', 'a := ifactor(n!)', ' ifactor( f(2) )']) expect(isFactorization(code)).toBe(true);
    for (const code of ['expand(ifactor(8))', 'ifactor(8)+1', 'factor(x^2-1)', 'ifactors(8)', 'ifactor']) expect(isFactorization(code)).toBe(false);
  });

  it('mostra cada fator entre parênteses', () => {
    expect(showFactors('2^3*3^2*5')).toEqual({
      text: '(2)^3*(3)^2*(5)',
      latex: '\\left(2\\right)^{3}\\,\\left(3\\right)^{2}\\,\\left(5\\right)',
    });
    expect(showFactors('-97')?.text).toBe('-(97)');
    for (const other of ['1', '0', '-1', 'x', '2*x']) expect(showFactors(other)).toBeNull();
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

  it('um resultado entre aspas aparece como foi escrito, e o % o avalia', () => {
    engine.evaluate('restart;');
    expect(texts("x := 5: 'x'; %; y := 'x'; y;")).toEqual(['x', '5', 'y := x', '5']);
    expect(texts("a := 2: 'a'+a; 'a+a'; 'sin(Pi)'; %;")).toEqual(['a+2', '2*a', 'sin(Pi)', '0']);
    expect(texts("t := 'int(u^2, u)'; t; ['a', a, 'x'+'x'];")).toEqual(['t := int(u^2,u)', '1/3*u^3', '[a,2,2*x]']);
    // dentro de uma chamada as aspas só protegem o argumento
    expect(texts("k := 4: sum('k', 'k'=1..3);")).toEqual(['6']);
  });

  it("x := 'x' desatribui e mostra o próprio nome", () => {
    engine.evaluate('restart;');
    expect(texts("x := 5: x := 'x'; x^2; x := 'x';")).toEqual(['x := x', 'x^2', 'x := x']);
    expect(texts("p := 1: q := 2: p, q := 'p', 'q'; p+q;")).toEqual(['p, q := p,q', 'p+q']);
    expect(texts("Gamma := 2: Gamma := 'Gamma'; Gamma;")).toEqual(['Gamma := Gamma', 'Gamma']);
  });

  it('ifactor aparece fatorado, e o expand multiplica de volta', () => {
    engine.evaluate('restart;');
    expect(texts('ifactor(360); expand(%); n := ifactor(2^64+1); ifactor(1);')).toEqual([
      '(2)^3*(3)^2*(5)',
      '360',
      'n := (274177)*(67280421310721)',
      '1',
    ]);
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
