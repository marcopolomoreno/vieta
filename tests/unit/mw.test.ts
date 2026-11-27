import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { importMw, unescapeMaple } from '../../src/formats/mw/convert';
import { XmlError, parseXml, textContent } from '../../src/formats/mw/xml';
import type { Section } from '../../src/worksheet/model';

const fixture = readFileSync(path.resolve(import.meta.dirname, '../fixtures/mw/exemplo.mw'), 'utf8');

describe('parseXml', () => {
  it('lê elementos, atributos, entidades e CDATA', () => {
    const doc = parseXml('<?xml version="1.0"?><a x="1 &amp; 2"><b/>t&lt;u<![CDATA[<c>]]><!-- nada --></a>');
    const a = doc.children[0] as { name: string; attrs: Record<string, string> };
    expect(a.name).toBe('a');
    expect(a.attrs.x).toBe('1 & 2');
    expect(textContent(doc)).toBe('t<u<c>');
  });

  it('acusa XML mal formado', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(XmlError);
    expect(() => parseXml('<a>')).toThrow(XmlError);
  });
});

describe('unescapeMaple', () => {
  it('decodifica bytes UTF-8 em octal e a barra', () => {
    expect(unescapeMaple('Defini\\303\\247\\303\\265es \\134n')).toBe('Definições \\n');
  });
});

describe('importMw', () => {
  const { worksheet, version, stats } = importMw(fixture);

  it('lê versão, seções, texto e entradas', () => {
    expect(version).toBe('2020.2');
    expect(stats).toEqual({ sections: 2, groups: 4, texts: 1, skipped2d: 1 });
    const [first, sec] = worksheet.items;
    expect(first).toMatchObject({ kind: 'group', input: 'restart' });
    expect(sec).toMatchObject({ kind: 'section', title: 'Equações & testes', collapsed: false });
    const items = (sec as Section).children;
    expect(items[0]).toMatchObject({ kind: 'text', text: 'Texto com negrito e a <matemática>.' });
    // dois campos de entrada no mesmo grupo viram linhas do mesmo grupo
    expect(items[1]).toMatchObject({ kind: 'group', input: '# comentário\nf := x -> x^2:\nprintf("a\\n");' });
  });

  it('seção recolhida e entrada 2D (forma linear ou aviso)', () => {
    const inner = (worksheet.items[1] as Section).children[2] as Section;
    expect(inner).toMatchObject({ kind: 'section', title: 'Recolhida', collapsed: true });
    expect(inner.children.map((g) => (g as { input: string }).input)).toEqual([
      'int(x^2, x);',
      '# (entrada 2D que não foi possível importar)',
    ]);
  });

  it('rejeita XML que não é worksheet', () => {
    expect(() => importMw('<Outro/>')).toThrow(/Worksheet/);
  });
});
