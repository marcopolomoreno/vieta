import { describe, expect, it } from 'vitest';
import { type PrintfArg, formatPrintf } from '../../src/compat/printf';

const n = (text: string): PrintfArg => ({ text, isString: false });
const s = (text: string): PrintfArg => ({ text, isString: true });

describe('formatPrintf', () => {
  it('formata inteiros e floats como o C', () => {
    expect(formatPrintf('%d %g\n', [n('3'), n('2.5')])).toBe('3 2.5\n');
    expect(formatPrintf('%5d|%-5d|%05d', [n('42'), n('42'), n('-42')])).toBe('   42|42   |-0042');
    expect(formatPrintf('%f %.2f %8.3f', [n('3.14159'), n('2.5'), n('-1')])).toBe('3.141590 2.50   -1.000');
    expect(formatPrintf('%e %.2E', [n('12345.678'), n('0.000123')])).toBe('1.234568e+04 1.23E-04');
  });

  it('%g escolhe notação e tira zeros', () => {
    expect(formatPrintf('%g %g %g %g', [n('100000'), n('1000000'), n('0.0001'), n('0.00001')])).toBe('100000 1e+06 0.0001 1e-05');
    expect(formatPrintf('%g %g %.3g', [n('5.0'), n('7.68465608'), n('7.68465608')])).toBe('5 7.68466 7.68');
    expect(formatPrintf('%g', [n('3/4')])).toBe('0.75');
  });

  it('%s, %a, %q, %c e %%', () => {
    expect(formatPrintf('%s=%a', [s('x'), n('x^2+1')])).toBe('x=x^2+1');
    expect(formatPrintf('%a', [s('txt')])).toBe('"txt"');
    expect(formatPrintf('%d: %q', [n('1'), n('a'), n('b+c')])).toBe('1: a, b+c');
    expect(formatPrintf('100%% %c', [s('abc')])).toBe('100% a');
  });

  it('largura e precisão com *', () => {
    expect(formatPrintf('%*.*f', [n('8'), n('2'), n('3.14159')])).toBe('    3.14');
  });

  it('argumento simbólico em %d/%g sai em forma linear', () => {
    expect(formatPrintf('%g', [n('x+1')])).toBe('x+1');
  });
});
