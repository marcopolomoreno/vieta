import { describe, expect, it } from 'vitest';
import { type CorpusResult, renderReport } from '../../scripts/corpus/report';

const result: CorpusResult = {
  generatedAt: '2026-11-26 12:00',
  files: [
    { file: 'a.mws', version: '4 0', groups: 3, statements: 4, ms: 100, packages: ['linalg', 'plots'] },
    { file: 'b.mws', version: '5 0', groups: 2, statements: 3, ms: 50, packages: ['linalg'], problem: 'não foi possível ler' },
  ],
  statements: [
    { file: 'a.mws', group: 1, code: 'with(linalg)', outcome: 'unknown', command: 'with', unknown: ['with'] },
    { file: 'b.mws', group: 1, code: 'with(linalg)', outcome: 'unknown', command: 'with', unknown: ['with'] },
    { file: 'a.mws', group: 2, code: 'intparts(Int(x*exp(x),x), x)', outcome: 'unknown', command: 'intparts', unknown: ['intparts'] },
    { file: 'a.mws', group: 2, code: 'diff(S, b$2)', outcome: 'error', command: 'diff', message: 'Error, (in diff) bad Argument Value' },
    { file: 'a.mws', group: 3, code: 'plot(sin(x), x=0..1)', outcome: 'graphic', command: 'plot' },
    { file: 'b.mws', group: 2, code: 'ifactor(2^64+1)', outcome: 'timeout', message: 'mais de 30 s' },
    { file: 'b.mws', group: 2, code: 'x := 1', outcome: 'ok' },
  ],
};

describe('renderReport', () => {
  const md = renderReport(result);

  it('ordena funções desconhecidas por frequência', () => {
    const unknownSection = md.split('## Funções que não existem no Giac')[1].split('##')[0];
    expect(unknownSection.indexOf('`with`')).toBeLessThan(unknownSection.indexOf('`intparts`'));
    expect(unknownSection).toMatch(/\| `with` \| 2 \| 2 \|/);
  });

  it('lista falhas, gráficos, pacotes e problemas', () => {
    expect(md).toMatch(/\| `diff` \| 1 \| 1 \| Error, \(in diff\) bad Argument Value \|/);
    expect(md).toContain('## Gráficos (Fase 4)');
    expect(md).toMatch(/\| `linalg` \| 2 \|/);
    expect(md).toContain('tempo esgotado');
    expect(md).toContain('não foi possível ler');
  });

  it('protege barras e crases nas células', () => {
    const md2 = renderReport({ ...result, statements: [{ file: 'a', group: 1, code: 'a|b `c`', outcome: 'unknown', unknown: ['a'] }] });
    expect(md2).toContain('a\\|b ʼcʼ');
  });
});
