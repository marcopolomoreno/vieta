import { describe, expect, it } from 'vitest';
import { CwsError, parse, serialize } from '../../src/formats/cws';
import type { Output } from '../../src/kernel/engine';
import {
  type Worksheet, flatten, group, groups, inheritPlotSizes, insertAfter, locate, nextGroup, outdent, para, remove, removeMany, section, wrapInSection,
} from '../../src/worksheet/model';

const strip = (ws: Worksheet): unknown => JSON.parse(JSON.stringify(ws, (k, v) => (k === 'id' ? undefined : v)));

function sample(): Worksheet {
  return {
    items: [
      para('Introdução'),
      section('Derivadas', [
        group('diff(x^2,x);', [{ kind: 'math', latex: '2\\,x', text: '2*x' }]),
        section('Sub', [group('a:=1:')]),
      ]),
      group('int(x,x);'),
    ],
  };
}

describe('modelo', () => {
  it('localiza itens aninhados e percorre grupos em ordem', () => {
    const ws = sample();
    const all = groups(ws);
    expect(all.map((g) => g.input)).toEqual(['diff(x^2,x);', 'a:=1:', 'int(x,x);']);
    expect(nextGroup(ws, all[0].id)?.input).toBe('a:=1:');
    expect(nextGroup(ws, all[2].id)).toBeNull();
    expect(locate(ws, all[1].id)?.parent?.title).toBe('Sub');
  });

  it('insere depois de um item dentro de seção', () => {
    const ws = sample();
    const first = groups(ws)[0];
    insertAfter(ws, first.id, group('novo;'));
    expect(groups(ws).map((g) => g.input)[1]).toBe('novo;');
  });

  it('remove e nunca deixa a worksheet vazia', () => {
    const ws: Worksheet = { items: [group('x;')] };
    remove(ws, ws.items[0].id);
    expect(ws.items).toHaveLength(1);
    expect(ws.items[0].kind).toBe('group');
  });

  it('recuar cria seção e desrecuar desfaz', () => {
    const ws: Worksheet = { items: [group('a;'), group('b;')] };
    const b = ws.items[1];
    const sec = wrapInSection(ws, b.id)!;
    expect(ws.items[1]).toBe(sec);
    expect(sec.children[0]).toBe(b);
    expect(outdent(ws, b.id)).toBe(true);
    expect(ws.items.map((i) => i.kind)).toEqual(['group', 'group']);
  });

  it('flatten inclui as seções', () => {
    expect(flatten(sample().items).map((i) => i.kind)).toEqual(['text', 'section', 'group', 'section', 'group', 'group']);
  });
});

describe('removeMany (seleção através de vários grupos)', () => {
  it('apaga os itens, inclusive dentro de seções, e devolve o anterior para foco', () => {
    const a = group('1+1;'), b = group('a+a;'), c = group('q+q;'), d = group('x;');
    const s = section('S', [c, d]);
    const ws: Worksheet = { items: [a, b, s] };
    expect(removeMany(ws, new Set([b.id, c.id]))?.id).toBe(a.id);
    expect(flatten(ws.items).map((i) => i.id)).toEqual([a.id, s.id, d.id]);
  });

  it('seção apagada leva os filhos; a worksheet nunca fica vazia', () => {
    const s = section('S', [group('x;')]);
    const ws: Worksheet = { items: [s] };
    const focus = removeMany(ws, new Set([s.id]));
    expect(ws.items).toHaveLength(1);
    expect(ws.items[0].kind).toBe('group');
    expect(focus?.id).toBe(ws.items[0].id);
  });
});

describe('formato .cws', () => {
  it('ida e volta preserva a estrutura e as saídas', () => {
    const ws = sample();
    (ws.items[1] as ReturnType<typeof section>).collapsed = true;
    const back = parse(serialize(ws));
    expect(strip(back)).toEqual(strip(ws));
  });

  it('grava cabeçalho com formato e versão', () => {
    const json = JSON.parse(serialize(sample(), 'Vieta 0.1.0'));
    expect(json).toMatchObject({ format: 'vieta-worksheet', version: 1, app: 'Vieta 0.1.0' });
  });

  it('abre arquivos gravados quando o app se chamava Calc', () => {
    const ws = parse('{"format":"calc-worksheet","version":1,"app":"Calc 0.1.0","items":[{"kind":"text","text":"oi"}]}');
    expect(ws.items).toHaveLength(1);
  });

  it('rejeita arquivos que não são worksheets', () => {
    expect(() => parse('não é json')).toThrow(CwsError);
    expect(() => parse('{"format":"outro"}')).toThrow(CwsError);
    expect(() => parse('{"format":"vieta-worksheet","version":99,"items":[]}')).toThrow(/mais nova/);
  });

  it('descarta saídas malformadas sem falhar', () => {
    const ws = parse(JSON.stringify({
      format: 'vieta-worksheet', version: 1,
      items: [{ kind: 'group', input: 'x;', outputs: [{ kind: 'math' }, { kind: 'error', text: 'Error, x' }] }],
    }));
    expect((ws.items[0] as ReturnType<typeof group>).outputs).toEqual([{ kind: 'error', text: 'Error, x' }]);
  });
});

/** Gráfico mínimo (uma curva) para os testes de tamanho. */
const plotOut = (size?: { w: number; h: number }): Output => ({
  kind: 'plot',
  plot: {
    animated: false,
    frames: [{
      dim: 2, curves: [{ xy: [0, 0, 1, 1] }], texts: [], view: {}, labels: ['x', 'y'], axes: 'normal',
      constrained: false, gridlines: false, log: { x: false, y: false },
    }],
  } as unknown as Extract<Output, { kind: 'plot' }>['plot'],
  ...(size ? { size } : {}),
});

describe('tamanho dos gráficos', () => {
  it('vai para o .cws e volta', () => {
    const ws: Worksheet = { items: [group('plot(x,x=0..1);', [plotOut({ w: 600, h: 420 })])] };
    const back = parse(serialize(ws));
    const out = (back.items[0] as { outputs: Output[] }).outputs[0];
    expect(out.kind === 'plot' && out.size).toEqual({ w: 600, h: 420 });
  });

  it('sem tamanho, o arquivo não ganha o campo', () => {
    const ws: Worksheet = { items: [group('plot(x,x=0..1);', [plotOut()])] };
    expect(serialize(ws)).not.toContain('"size"');
  });

  it('tamanho estranho no arquivo: o gráfico fica, com o tamanho padrão', () => {
    const ws: Worksheet = { items: [group('plot(x,x=0..1);', [plotOut({ w: -3, h: 1e9 })])] };
    const out = (parse(serialize(ws)).items[0] as { outputs: Output[] }).outputs[0];
    expect(out.kind).toBe('plot');
    expect(out.kind === 'plot' && out.size).toBeUndefined();
  });

  it('reexecutar: o n-ésimo gráfico herda o tamanho do n-ésimo de antes', () => {
    const before = [plotOut({ w: 500, h: 300 }), { kind: 'math', latex: '1', text: '1' } as Output, plotOut()];
    const after = [plotOut(), plotOut(), plotOut()];
    inheritPlotSizes(before, after);
    expect(after.map((o) => o.kind === 'plot' && o.size)).toEqual([{ w: 500, h: 300 }, undefined, undefined]);
  });
});
