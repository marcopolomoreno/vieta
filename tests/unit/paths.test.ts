import { describe, expect, it } from 'vitest';
import { baseName, collapseDots, dirName, joinPath, resolvePath } from '../../src/paths';

describe('nome e pasta', () => {
  it('no macOS e nos caminhos virtuais', () => {
    expect(baseName('/Users/ana/notas.vws')).toBe('notas.vws');
    expect(dirName('/Users/ana/notas.vws')).toBe('/Users/ana');
    expect(dirName('/notas.vws')).toBe('/');
    expect(baseName('web:3/notas.vws')).toBe('notas.vws');
    expect(dirName('web:3/notas.vws')).toBe('web:3');
    expect(dirName('notas.vws')).toBeNull();
    // no Mac a \ é um caractere do nome
    expect(baseName('/tmp/a\\b.vws')).toBe('a\\b.vws');
  });

  it('no Windows, com unidade ou na rede', () => {
    expect(baseName('C:\\Users\\Ana\\notas.vws')).toBe('notas.vws');
    expect(dirName('C:\\Users\\Ana\\notas.vws')).toBe('C:\\Users\\Ana');
    expect(dirName('C:\\notas.vws')).toBe('C:\\');
    expect(baseName('\\\\servidor\\aulas\\notas.vws')).toBe('notas.vws');
    expect(dirName('\\\\servidor\\aulas\\notas.vws')).toBe('\\\\servidor\\aulas');
    expect(baseName('C:/misto\\notas.vws')).toBe('notas.vws');
  });
});

describe('juntar', () => {
  it('usa o separador da pasta, sem duplicar', () => {
    expect(joinPath('/Users/ana', 'a.txt')).toBe('/Users/ana/a.txt');
    expect(joinPath('/', 'a.txt')).toBe('/a.txt');
    expect(joinPath('C:\\dados', 'sub/a.txt')).toBe('C:\\dados\\sub\\a.txt');
    expect(joinPath('C:\\', 'a.txt')).toBe('C:\\a.txt');
  });
});

describe('arquivos pedidos pela worksheet', () => {
  const home = 'C:\\Users\\Ana';
  const folder = 'D:\\aulas';

  it('absolutos ficam como estão', () => {
    for (const p of ['C:\\x\\a.txt', 'c:/x/a.txt', '\\\\servidor\\x\\a.txt', '/tmp/a.txt']) {
      expect(resolvePath(p, folder, home)).toBe(p);
    }
  });

  it('relativos valem a partir da worksheet, ou da pasta pessoal', () => {
    expect(resolvePath('a.txt', folder, home)).toBe('D:\\aulas\\a.txt');
    expect(resolvePath('.\\a.txt', folder, home)).toBe('D:\\aulas\\a.txt');
    expect(resolvePath('a.txt', null, home)).toBe('C:\\Users\\Ana\\a.txt');
    expect(resolvePath('~/dados/a.txt', folder, home)).toBe('C:\\Users\\Ana\\dados\\a.txt');
    expect(resolvePath('./a.txt', '/Users/ana/aulas', '/Users/ana')).toBe('/Users/ana/aulas/a.txt');
  });
});

describe('collapseDots', () => {
  it.each([
    ['/home/a/aulas/../dados.txt', '/home/a/dados.txt'],
    ['/a/./b//c', '/a/b/c'],
    ['/..', '/'],
    ['C:\\aulas\\..\\..\\x.txt', 'C:\\x.txt'],
    ['C:\\aulas/dados\\x.txt', 'C:\\aulas\\dados\\x.txt'],
    ['\\\\srv\\pasta\\..\\x.txt', '\\\\srv\\pasta\\x.txt'],
  ])('%s → %s', (from, to) => {
    expect(collapseDots(from)).toBe(to);
  });
});

describe('o espaço que o Giac põe antes de `..`', () => {
  it('sai dos trechos que sobem de pasta', () => {
    expect(resolvePath(' ../a.txt', '/x/y', '/h')).toBe('/x/y/../a.txt');
    expect(resolvePath('d/ ../ ../a.txt', '/x', '/h')).toBe('/x/d/../../a.txt');
    expect(resolvePath(' ..\\a.txt', 'C:\\x', 'C:\\h')).toBe('C:\\x\\..\\a.txt');
  });
  it('fica onde não é um trecho `..`', () => {
    expect(resolvePath('a ..b', '/x', '/h')).toBe('/x/a ..b');
  });
});
