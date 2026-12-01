import { beforeAll, describe, expect, it } from 'vitest';
import { splitStatements } from '../../src/compat/split';
import { helpLines, helpNames, helpTopic, similarNames } from '../../src/help/help';
import { TOPICS } from '../../src/help/topics';
import { Engine } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(await loadGiacNode());
});

describe('?nome na separação das instruções', () => {
  const codes = (s: string) => splitStatements(s).map((x) => [x.code, x.terminator]);

  it('vai até o fim da linha, sem precisar de ; e sem engolir a instrução seguinte', () => {
    expect(codes('?plot\nx:=1;')).toEqual([['?plot', ';'], ['x:=1', ';']]);
    expect(codes('x:=1; ?diff;\ny;')).toEqual([['x:=1', ';'], ['?diff', ';'], ['y', ';']]);
    expect(codes('  ? sin  ')).toEqual([['? sin', ';']]);
  });

  it('só vale no começo da instrução', () => {
    expect(codes('x := "?a";')).toEqual([['x := "?a"', ';']]);
  });
});

describe('consulta', () => {
  it('acha o comando em várias formas de escrever', () => {
    expect(helpTopic('?diff').found?.name).toBe('diff');
    expect(helpTopic('? plots,display').found?.name).toBe('display');
    expect(helpTopic('?plot[options]').found?.name).toBe('plot');
    expect(helpTopic('?index[function]').found).toBeNull();
  });

  it('distingue maiúsculas: Int não é int', () => {
    expect(helpTopic('?Int').found?.name).toBe('Int');
    expect(helpTopic('?int').found?.name).toBe('int');
  });

  it('comando só com shim ganha uma ajuda gerada dos exemplos testados', () => {
    const t = helpTopic('?sprintf').found;
    expect(t?.name).toBe('sprintf');
    expect(t?.examples.length).toBeGreaterThan(0);
  });

  it('nome desconhecido sugere parecidos e a lista', () => {
    const lines = helpLines('?difff');
    expect(lines[0]).toContain('Sem ajuda para "difff"');
    expect(lines.join('\n')).toContain('diff');
    expect(similarNames('xyzzyx')).toEqual([]);
  });

  it('? sozinho lista os comandos', () => {
    expect(helpLines('?').join('\n')).toContain(helpNames()[0]);
  });
});

describe('no Engine', () => {
  const text = (src: string) => engine.evaluate(src).map((o) => ('text' in o ? o.text : o.kind)).join('\n');

  it('?nome mostra a ajuda como saída de texto, sem ;', () => {
    const out = engine.evaluate('?diff');
    expect(out.every((o) => o.kind === 'text')).toBe(true);
    expect(text('?diff')).toContain('Deriva uma expressão');
  });

  it('não muda o % nem os nomes', () => {
    engine.evaluate('restart; 7;');
    engine.evaluate('?int');
    expect(engine.evaluate('%;').map((o) => ('text' in o ? o.text : ''))).toEqual(['7']);
  });

  it('continua com a instrução seguinte depois da ajuda', () => {
    const out = engine.evaluate('?diff\n1+1;');
    expect(out[out.length - 1]).toMatchObject({ kind: 'math', text: '2' });
  });
});

describe('exemplos da ajuda', () => {
  for (const t of TOPICS) {
    it(`${t.name}: os exemplos rodam sem erro`, () => {
      engine.evaluate('restart;');
      for (const example of t.examples) {
        const out = engine.evaluate(example);
        const bad = out.filter((o) => o.kind === 'error');
        expect(bad, `${example} → ${JSON.stringify(bad)}`).toEqual([]);
      }
    });
  }
});
