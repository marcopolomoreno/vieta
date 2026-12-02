import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeText } from '../../src/formats/decode';
import { importMws } from '../../src/formats/mws/convert';
import { MwsSyntaxError, parseMwsTree, stringLengthMismatches } from '../../src/formats/mws/tree';
import { type Group, type Item, type Section, flatten } from '../../src/worksheet/model';

const fixture = (name: string) =>
  decodeText(new Uint8Array(readFileSync(path.resolve(import.meta.dirname, '../fixtures/mws', name))));

const strip = (items: Item[]): unknown =>
  JSON.parse(JSON.stringify(items, (k, v) => (k === 'id' || k === 'outputs' ? undefined : v)));

describe('parseMwsTree', () => {
  it('lê elementos, números e strings aninhados', () => {
    expect(parseMwsTree('{A 1 -2 "x" {B "y" 3.5 }}')).toEqual([
      { tag: 'A', args: [1, -2, 'x', { tag: 'B', args: ['y', 3.5] }] },
    ]);
  });

  it('descarta quebras de linha do empacotamento, mesmo no meio de strings e números', () => {
    const wrapped = '{PSTYLE "War\nning" -1 1\n2 }';
    expect(parseMwsTree(wrapped)[0].args).toEqual(['Warning', -1, 12]);
  });

  it('trata \\+ como continuação e \\n, \\", \\\\, \\{ como escapes', () => {
    const t = parseMwsTree('{MPLTEXT 1 0 0 "a \\+\nb\\n\\"c\\" \\\\ \\{d\\}" }')[0];
    expect(t.args[3]).toBe('a b\n"c" \\ {d}');
  });

  it('lê \\ddd (octal) como caractere do Windows-1252: transi\\347\\343o = transição', () => {
    const t = parseMwsTree('{MPLTEXT 1 0 12 "transi\\347\\343o:=1" }')[0];
    expect(t.args[3]).toBe('transição:=1');
    expect(stringLengthMismatches([t])).toBe(0);
  });

  it('acusa erros de estrutura', () => {
    expect(() => parseMwsTree('{A 1 ')).toThrow(MwsSyntaxError);
    expect(() => parseMwsTree('{A "sem fim }')).toThrow(MwsSyntaxError);
    expect(() => parseMwsTree('lixo')).toThrow(MwsSyntaxError);
  });
});

describe('importMws (fixture sintético em Windows-1252)', () => {
  const src = fixture('exemplo.mws');
  const r = importMws(src);
  const all = flatten(r.worksheet.items);
  const inputs = all.filter((i): i is Group => i.kind === 'group').map((g) => g.input);

  it('decodifica Windows-1252 e confere os comprimentos declarados', () => {
    expect(src).toContain('Acentuação: ação, função');
    expect(r.version).toBe('4 0');
    expect(r.stats.lengthMismatches).toBe(0);
    expect(stringLengthMismatches(parseMwsTree(src))).toBe(0);
  });

  it('extrai as entradas na ordem, juntando linhas do mesmo grupo', () => {
    expect(inputs).toEqual([
      'restart;',
      'diff(sin(x)^2, x);',
      'f := x -> x^3:\nint(f(x), x);',
      's := "uma \\"string\\" com {chaves} e \\\\ barra";',
      'x+;',
      'with(linalg):\nA := matrix([[1,2],[3,4]]);',
      'evalf(Pi, 20);',
      'plot(sin(x), x = 0..2*Pi);',
      '',
    ]);
  });

  it('monta seções aninhadas com título e estado recolhido', () => {
    const secs = all.filter((i): i is Section => i.kind === 'section');
    expect(secs.map((s) => [s.title, s.collapsed])).toEqual([
      ['Derivadas e integrais', false],
      ['Álgebra linear (recolhida)', true],
    ]);
    expect(secs[0].children.some((c) => c === secs[1])).toBe(true);
  });

  it('mantém texto (com matemática em linha) e ignora as saídas guardadas', () => {
    const texts = all.filter((i) => i.kind === 'text').map((t) => (t as { text: string }).text);
    expect(texts).toEqual([
      'Exemplo de worksheet clássica',
      'Cálculo básico com a função x^2 e outras.',
      'Fim. Acentuação: ação, função, número.',
    ]);
    expect(JSON.stringify(strip(r.worksheet.items))).not.toMatch(/XPPMATH|unexpected|CURVES/);
  });

  it('o resultado não depende do empacotamento das linhas', () => {
    const unwrapped = src.replace(/\\\+\r?\n/g, '').replace(/\r?\n/g, '');
    expect(strip(importMws(unwrapped).worksheet.items)).toEqual(strip(r.worksheet.items));
  });
});

describe('decodeText', () => {
  it('usa UTF-8 quando válido e Windows-1252 caso contrário', () => {
    expect(decodeText(new TextEncoder().encode('ação'))).toBe('ação');
    expect(decodeText(new Uint8Array([0x61, 0xe7, 0xe3, 0x6f, 0x93, 0x94]))).toBe('ação\u201c\u201d');
  });
});
