import { describe, expect, it } from 'vitest';
import { detokenize, matchGroup, tokenize } from '../../src/compat/tokens';

const kinds = (s: string) => tokenize(s).filter((t) => t.kind !== 'space').map((t) => `${t.kind}:${t.text}`);

describe('tokenize', () => {
  it('reconstrói a entrada exata', () => {
    const src = 'f := proc(x) # comentário\n  `a b` := "s""q"; x^2.5e-3 + .5 end proc;';
    expect(detokenize(tokenize(src))).toBe(src);
  });

  it('separa números, intervalos e operadores', () => {
    expect(kinds('x=1..n')).toEqual(['name:x', 'op:=', 'num:1', 'op:..', 'name:n']);
    expect(kinds('a:=1.5e3*.2')).toEqual(['name:a', 'op::=', 'num:1.5e3', 'op:*', 'num:.2']);
    expect(kinds("Gamma['12']")).toEqual(['name:Gamma', 'op:[', "op:'", 'num:12', "op:'", 'op:]']);
  });

  it('não olha dentro de strings, crases e comentários', () => {
    expect(kinds('printf("Re(%d)", Re) # Re')).toEqual(['name:printf', 'op:(', 'str:"Re(%d)"', 'op:,', 'name:Re', 'op:)', 'comment:# Re']);
    expect(kinds('`Re x`')).toEqual(['qname:`Re x`']);
  });
});

describe('matchGroup', () => {
  it('acha o fechamento e os argumentos de nível de cima', () => {
    const t = tokenize('f(a, g(b, c), [d, e])');
    const g = matchGroup(t, 1)!;
    expect(g.close).toBe(t.length - 1);
    expect(g.args.map(([a, b]) => detokenize(t.slice(a, b)).trim())).toEqual(['a', 'g(b, c)', '[d, e]']);
  });

  it('devolve null se não fecha', () => {
    expect(matchGroup(tokenize('f(a, (b)'), 1)).toBeNull();
  });
});
