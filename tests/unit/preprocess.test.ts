import { describe, expect, it } from 'vitest';
import { postprocess } from '../../src/compat/postprocess';
import { nativeCall, preprocess } from '../../src/compat/preprocess';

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

  it('deixa strings, comentários e crases em paz', () => {
    expect(preprocess('cat("Gamma=", Gamma) # Gamma')).toBe('cat("Gamma=", Gamma__) # Gamma');
    expect(preprocess('`Gamma`')).toBe('`Gamma`');
  });

  it('reescreve chamadas, com argumentos já traduzidos', () => {
    expect(preprocess('seq(Re(v), v in L)')).toBe('seq(re(v), v=[op(L)])');
    expect(preprocess('seq(v, v=1..3)')).toBe('seq(v, v=1..3)');
    expect(preprocess('trapezoid(f, x=0..1)')).toBe('calc_trapezoid(f, x=0..1,4)');
    expect(preprocess('student[trapezoid](f, x=0..1, N)')).toBe('calc_trapezoid(f, x=0..1, N)');
    expect(preprocess('z:=solve({x11,x22},{a[11],b[12]})')).toBe('z:=calc_solve({x11,x22},{a[11],b[12]})');
    expect(preprocess('solve(x^2=2, x)')).toBe('solve(x^2=2, x)');
  });

  it('reconhece instruções nativas', () => {
    expect(nativeCall('with(plots)')?.args).toEqual(['plots']);
    expect(nativeCall('with(plots) + 1')).toBeNull();
    expect(nativeCall('f(with)')).toBeNull();
  });
});

describe('postprocess', () => {
  it('desfaz as trocas na saída', () => {
    expect(postprocess('re(z)+Gamma__[12]*conj(w)')).toBe('Re(z)+Gamma[12]*conjugate(w)');
    expect(postprocess('Gamma(x)')).toBe('GAMMA(x)');
    expect(postprocess('calc_trapezoid(f,x=0..1,4)')).toBe('trapezoid(f,x=0..1,4)');
  });

  it('em texto livre só desfaz nomes inventados', () => {
    expect(postprocess('re-run Gamma__=2', 'text')).toBe('re-run Gamma=2');
  });
});
