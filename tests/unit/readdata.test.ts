import { beforeAll, describe, expect, it } from 'vitest';
import { dataLiteral } from '../../src/compat/shims/io';
import { Engine, type GiacBinding, type Output } from '../../src/kernel/engine';
import { resolvePath } from '../../src/paths';
import { loadGiacNode } from '../helpers/giac-node';

const FILES: Record<string, string> = {
  'uma.txt': '1\r\n2.5\r\n\r\n-3e2\r\n',
  'duas.txt': '1\t2\n3   4 999\n5\n',
  'nomes.txt': 'ana 7\nbia "x\\y" 8\n',
  'ruim.txt': '1 2\n3 abc\n',
  'C:\\dados\\a.txt': '4\n',
  'vazio.txt': '',
};

let engine: Engine;
let giac: GiacBinding;
beforeAll(async () => {
  giac = await loadGiacNode();
  engine = new Engine(giac, {}, (name) => {
    if (!(name in FILES)) throw new Error(`file or directory does not exist or cannot be read: ${name}`);
    return FILES[name];
  });
});

const texts = (out: Output[]) => out.map((o) => ('text' in o ? o.text : o.kind));
const run = (src: string) => {
  engine.evaluate('restart;');
  return texts(engine.evaluate(src));
};

describe('dataLiteral', () => {
  it('escreve os números como decimais do Giac', () => {
    expect(dataLiteral('3 +.5 2. -4E-2', ['float'], 4)).toBe('[[3.0,0.5,2.0,-4.0E-2]]');
    expect(dataLiteral('+7 -8', ['integer'], 2)).toBe('[[7,-8]]');
  });
  it('escapa aspas e barras dos textos', () => {
    expect(dataLiteral('a"b c\\d', ['string'], 2)).toBe('[["a""b","c\\\\d"]]');
  });
  it('diz a linha do que não é número', () => {
    expect(() => dataLiteral('1\nx', ['float'], 1)).toThrow('line 2: "x" is not a number');
    expect(() => dataLiteral('1.5', ['integer'], 1)).toThrow('is not an integer');
  });
});

describe('readdata no Giac', () => {
  it('uma coluna vira lista de decimais; linhas em branco são puladas', () => {
    expect(run('d := readdata("uma.txt"): d[1]; d[3]; nops(d);')).toEqual(['1.0', '-300.0', '3']);
  });
  it('várias colunas: uma lista por linha; sobra é ignorada e linha curta fica curta', () => {
    expect(run('d := readdata("duas.txt", 2): d[2]; d[3]; nops(d);')).toEqual(['[3.0,4.0]', '[5.0]', '3']);
  });
  it('formato e lista de formatos', () => {
    expect(run('readdata("duas.txt", integer, 2)[1];')).toEqual(['[1,2]']);
    expect(run('readdata("nomes.txt", [string, string])[2];')).toEqual(['["bia","""x\\y"""]']);
    expect(run('readdata("duas.txt", [integer, float])[1];')).toEqual(['[1,2.0]']);
  });
  it('o nome pode ser calculado, dentro de laço e de procedimento', () => {
    expect(run('f := "uma.txt": s := 0: for k to 3 do s := s + readdata(f)[k] od: s;')).toEqual(['-296.5']);
    expect(run('g := proc(a) nops(readdata(a)) end: g("uma.txt") + g("duas.txt");')).toEqual(['6']);
  });
  it('caminho do Windows chega inteiro', () => {
    expect(run('readdata("C:\\\\dados\\\\a.txt");')).toEqual(['[4.0]']);
  });
  it('o `../` sobrevive ao espaço que o Giac põe nos textos', () => {
    // o motor recebe o nome já alterado; quem resolve o caminho desfaz
    let asked = '';
    const spy = new Engine(giac, {}, (name) => ((asked = name), '1\n'));
    spy.evaluate('readdata("../a.txt");');
    expect(resolvePath(asked, '/x/y', '/h')).toBe('/x/y/../a.txt');
  });
  it('arquivo vazio dá a lista vazia', () => {
    expect(run('nops(readdata("vazio.txt"));')).toEqual(['0']);
  });
  it('erros saem com a explicação e o kernel segue', () => {
    expect(run('readdata("nao.txt");')).toEqual(['Error, (in readdata) file or directory does not exist or cannot be read: nao.txt']);
    expect(run('readdata("ruim.txt", 2);')).toEqual(['Error, (in readdata) line 2: "abc" is not a number']);
    expect(run('readdata("uma.txt", 0);')).toEqual(['Error, (in readdata) the number of columns must be a positive integer']);
    expect(texts(engine.evaluate('1+1;'))).toEqual(['2']);
  });
});
