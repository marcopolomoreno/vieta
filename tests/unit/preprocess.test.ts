import { describe, expect, it } from 'vitest';
import { postprocess } from '../../src/compat/postprocess';
import { evalAssignedValue, nativeCall, preprocess } from '../../src/compat/preprocess';

describe('preprocess', () => {
  it('troca nomes protegidos e funções em toda parte, inclusive em laços', () => {
    expect(preprocess("Gamma['12'] := 2.5")).toBe("Gamma__['12'] := 2.5");
    expect(preprocess('for k to 3 do A[k] := Re(z[k]) od')).toBe('for k to 3 do A[k] := re(z[k]) od');
    expect(preprocess('map(Im, L)')).toBe('map(im, L)');
  });

  it("separa sequências entre aspas: 'a,b' → 'a','b'", () => {
    expect(preprocess("rho['11,dc'] := 1")).toBe("rho['11','dc'] := 1");
    expect(preprocess("x['2*a-b']")).toBe("x['2*a-b']");
    expect(preprocess("'f(a,b)'")).toBe("'f(a,b)'");
  });

  it('não confunde a aspa que fecha com uma que abre: cada par fica como está', () => {
    for (const s of ["f('u','v','w')", "f(g, 'a'=1, 'b'=2)", "''x'', y", "'x' + 1, y"]) expect(preprocess(s)).toBe(s);
    // dentro de um par, e depois dele, as sequências continuam sendo separadas
    expect(preprocess("f('u', x['p,q'])")).toBe("f('u', x['p','q'])");
    expect(preprocess("'g(x['p,q'])', 'v'")).toBe("'g(x['p','q'])', 'v'");
    expect(preprocess("''p,q''")).toBe("''p','q''");
  });

  it('deixa strings, comentários e crases em paz', () => {
    expect(preprocess('cat("Gamma=", Gamma) # Gamma')).toBe('cat("Gamma=", Gamma__) # Gamma');
    expect(preprocess('`Gamma`')).toBe('`Gamma`');
  });

  it('reescreve chamadas, com argumentos já traduzidos', () => {
    expect(preprocess('seq(Re(v), v in L)')).toBe('calc_unseq([seq(re(v), v=[op(L)])])');
    expect(preprocess('seq(v, v=1..3)')).toBe('calc_unseq([seq(v, v=calc_rng(1..3,1))])');
    expect(preprocess('seq(op(L), v=1..3)')).toBe('calc_unseq([seq(calc_unseq([op(L)]), v=calc_rng(1..3,1))])');
    expect(preprocess('seq(v, v=5..1, -2)')).toBe('calc_unseq([seq(v, v=calc_rng(5..1, -2), -2)])');
    expect(preprocess('seq(v, v=[1,2])')).toBe('calc_unseq([seq(v, v=[1,2])])');
    expect(preprocess('add(v, v=5..1)')).toBe('add(v, v=calc_prng(5..1))');
    expect(preprocess('mul(v, v=r)')).toBe('product(v, v=calc_prng(r))');
    expect(preprocess('add(v, v={1,2})')).toBe('add(v, v={1,2})');
    expect(preprocess('mul(v, v in L)')).toBe('mul([seq(v, v=[op(L)])])');
    expect(preprocess('sum(v, v=5..1)')).toBe('sum(v, v=5..1)');
    expect(preprocess('map(op, L)')).toBe('map(op, L)');
    expect(preprocess('trapezoid(f, x=0..1)')).toBe('calc_trapezoid(f, x=0..1,4)');
    expect(preprocess('student[trapezoid](f, x=0..1, N)')).toBe('calc_trapezoid(f, x=0..1, N)');
    expect(preprocess('z:=solve({x11,x22},{a[11],b[12]})')).toBe('z:=calc_solve({x11,x22},{a[11],b[12]})');
    expect(preprocess('solve(x^2=2, x)')).toBe('calc_solve(x^2=2, x)');
  });

  it('reconhece instruções nativas', () => {
    expect(nativeCall('with(plots)')?.args).toEqual(['plots']);
    expect(nativeCall('with(plots) + 1')).toBeNull();
    expect(nativeCall('f(with)')).toBeNull();
  });
});

describe('evalAssignedValue', () => {
  it('avalia o lado direito das atribuições do nível de cima', () => {
    expect(evalAssignedValue('c := a+1')).toBe('c := eval(a+1)');
    expect(evalAssignedValue('T[i,j] := f(x)')).toBe('T[i,j] := eval(f(x))');
  });

  it('não mexe em procedimentos, setas, aspas e expressões', () => {
    for (const s of ["x := 'x'", 'f := proc(x) x end proc', 'g := x -> x^2', 'g := (x,y) -> x+y', 'a + b', 'for i to 3 do a := i od']) {
      expect(evalAssignedValue(s)).toBe(s);
    }
  });
});

describe('postprocess', () => {
  it('desfaz as trocas na saída', () => {
    expect(postprocess('re(z)+Gamma__[12]*conj(w)')).toBe('Re(z)+Gamma[12]*conjugate(w)');
    expect(postprocess('Gamma(x)')).toBe('GAMMA(x)');
    expect(postprocess('calc_trapezoid(f,x=0..1,4)')).toBe('trapezoid(f,x=0..1,4)');
    expect(postprocess('proc(n) calc_unseq([seq(calc_unseq([op([i])]),i=(1 .. n))]) end proc'))
      .toBe('proc(n) seq(op([i]),i=(1 .. n)) end proc');
    expect(postprocess('proc(L) calc_addall([L]) end proc')).toBe('proc(L) add(L) end proc');
    expect(postprocess('(n)->product(j,j=(calc_prng(1 .. n)))')).toBe('(n)->mul(j,j=(1 .. n))');
    expect(postprocess('(n)->add(j,j=(calc_prng(1 .. n)))')).toBe('(n)->add(j,j=(1 .. n))');
    expect(postprocess('(n)->product(j,j=(1 .. n))+calc_prng(n)')).toBe('(n)->product(j,j=(1 .. n))+n');
    expect(postprocess('product(product(j,j=(calc_prng(1 .. k))),k=(1 .. n))')).toBe('product(mul(j,j=(1 .. k)),k=(1 .. n))');
    expect(postprocess('calc_unseq([seq(j,j=(calc_rng((1 .. n),1)))])')).toBe('seq(j,j=((1 .. n)))');
  });

  it('o infinito positivo sai sem sinal; o sem sinal do Giac vira undefined', () => {
    expect(preprocess('int(f, x=-infinity..infinity)')).toBe('int(f, x=-plus_inf..plus_inf)');
    expect(postprocess('+infinity,-infinity')).toBe('infinity,-infinity');
    expect(postprocess('[x=(+infinity),(-infinity),(+infinity) .. 5]')).toBe('[x=infinity,(-infinity),infinity .. 5]');
    expect(postprocess('x++infinity-(+infinity)')).toBe('x+infinity-infinity');
    expect(postprocess('f(+infinity)')).toBe('f(infinity)');
    expect(postprocess('proc(a) if a<(+infinity) then return +infinity fi end')).toBe('proc(a) if a<infinity then return infinity fi end');
    expect(postprocess('infinity')).toBe('undefined');
    expect(postprocess('"+infinity"')).toBe('"+infinity"');
  });

  it('em texto livre só desfaz nomes inventados', () => {
    expect(postprocess('re-run Gamma__=2', 'text')).toBe('re-run Gamma=2');
  });
});
