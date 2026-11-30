import { describe, expect, it } from 'vitest';
import { CwsError, parse, serialize } from '../../src/formats/cws';
import type { Output } from '../../src/kernel/engine';
import {
  type Worksheet, emptyWorksheet, flatten, group, groups, inheritPlotSizes, insertAfter, isBlank, itemsText, locate, nextGroup, outdent, para, remove,
  removeMany, section, selectRange, stepSelection, wrapInSection,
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

  it('o foco não vai para dentro de uma seção recolhida', () => {
    const a = group('a;'), hidden = group('h;'), b = group('b;');
    const s = section('S', [hidden]);
    s.collapsed = true;
    const ws: Worksheet = { items: [a, s, b] };
    expect(removeMany(ws, new Set([b.id]))?.id).toBe(s.id);
  });
});

/** a, b, seção S (c, d), e. */
function selectionSample() {
  const a = group('a;'), b = group('b;'), c = group('c;'), d = group('d;'), e = group('e;');
  const s = section('S', [c, d]);
  const ws: Worksheet = { items: [a, b, s, e] };
  return { ws, a, b, s, c, d, e };
}

describe('selectRange (seleção de várias linhas)', () => {
  it('pega o intervalo, em qualquer sentido', () => {
    const { ws, a, b } = selectionSample();
    expect(selectRange(ws, a.id, b.id)).toEqual([a.id, b.id]);
    expect(selectRange(ws, b.id, a.id)).toEqual([a.id, b.id]);
    expect(selectRange(ws, b.id, b.id)).toEqual([b.id]);
  });

  it('seção coberta em parte: só os filhos no intervalo, o título fica', () => {
    const { ws, b, c, d, e } = selectionSample();
    expect(selectRange(ws, b.id, c.id)).toEqual([b.id, c.id]);
    expect(selectRange(ws, d.id, e.id)).toEqual([d.id, e.id]);
    expect(selectRange(ws, c.id, d.id)).toEqual([c.id, d.id]);
  });

  it('seção coberta inteira entra como um item só', () => {
    const { ws, b, s, d, e } = selectionSample();
    expect(selectRange(ws, b.id, d.id)).toEqual([b.id, s.id]);
    expect(selectRange(ws, e.id, b.id)).toEqual([b.id, s.id, e.id]);
  });

  it('ponta no título: a seção inteira', () => {
    const { ws, a, b, s, c } = selectionSample();
    expect(selectRange(ws, s.id, s.id)).toEqual([s.id]);
    expect(selectRange(ws, a.id, s.id)).toEqual([a.id, b.id, s.id]);
    expect(selectRange(ws, c.id, s.id)).toEqual([s.id]);
  });

  it('seção recolhida entra inteira; filho escondido não é ponta', () => {
    const { ws, b, s, c, e } = selectionSample();
    s.collapsed = true;
    expect(selectRange(ws, b.id, e.id)).toEqual([b.id, s.id, e.id]);
    expect(selectRange(ws, b.id, c.id)).toEqual([]);
  });

  it('apagar a seleção leva os comandos e as saídas', () => {
    const { ws, a, b, d, e } = selectionSample();
    b.outputs = [{ kind: 'math', latex: '1', text: '1' }];
    removeMany(ws, new Set(selectRange(ws, b.id, d.id)));
    expect(ws.items.map((i) => i.id)).toEqual([a.id, e.id]);
  });
});

describe('stepSelection (Shift+↑ e Shift+↓)', () => {
  it('anda uma linha e para nas bordas', () => {
    const { ws, a, b, e } = selectionSample();
    expect(stepSelection(ws, b.id, b.id, -1)).toBe(a.id);
    expect(stepSelection(ws, b.id, a.id, 1)).toBe(b.id);
    expect(stepSelection(ws, b.id, a.id, -1)).toBeNull();
    expect(stepSelection(ws, e.id, e.id, 1)).toBeNull();
  });

  it('descendo a partir do título de uma seção já inteira, pula os filhos', () => {
    const { ws, b, s, e } = selectionSample();
    expect(stepSelection(ws, b.id, s.id, 1)).toBe(e.id);
    expect(stepSelection(ws, s.id, s.id, 1)).toBe(e.id);
  });

  it('subindo até a seção de partida, não gasta toques nos filhos dela', () => {
    const { ws, s, e } = selectionSample();
    const head = stepSelection(ws, s.id, e.id, -1)!;
    expect(selectRange(ws, s.id, head)).toEqual([s.id]);
    expect(selectRange(ws, s.id, stepSelection(ws, s.id, head, -1)!)).not.toEqual([s.id]);
  });
});

describe('isBlank (nada a limpar)', () => {
  it('só um grupo, sem entrada nem saída', () => {
    expect(isBlank(emptyWorksheet())).toBe(true);
    expect(isBlank({ items: [group('1;')] })).toBe(false);
    expect(isBlank({ items: [group('', [{ kind: 'text', text: 'a' }])] })).toBe(false);
    expect(isBlank({ items: [group(), group()] })).toBe(false);
    expect(isBlank({ items: [para()] })).toBe(false);
    expect(isBlank({ items: [section('', [group()])] })).toBe(false);
  });
});

describe('itemsText (copiar a seleção)', () => {
  it('entradas, texto e títulos em ordem, sem saídas nem linhas vazias', () => {
    const g = group('x;', [{ kind: 'math', latex: 'x', text: 'x' }]);
    const p = para('nota');
    const s = section('Título', [group('y;'), group('')]);
    expect(itemsText({ items: [g, p, s] }, [g.id, p.id, s.id])).toBe('x;\nnota\nTítulo\ny;');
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

describe('luz dos gráficos 3D no .cws', () => {
  const plot3d = (surface: object, frame: object): Output => ({
    kind: 'plot',
    plot: { animated: false, frames: [{ dim: 3, surfaces: [{ nu: 1, nv: 1, xyz: [0, 0, 0], ...surface }], lines: [], ...frame }] },
  } as unknown as Output);
  const reopen = (out: Output) => (parse(serialize({ items: [group('p;', [out])] })).items[0] as { outputs: Output[] }).outputs[0] as unknown as { plot: { frames: Record<string, unknown>[] } };

  it('vai e volta', () => {
    const out = plot3d({ shading: 'xyz' }, { lightmodel: 'light1', lights: [[0, 0, 1, 1, 1]], ambient: [0, 0, 0] });
    expect(reopen(out)).toEqual(out);
  });

  it('valores estranhos são descartados e o gráfico fica', () => {
    const [frame] = reopen(plot3d({ shading: 'nope' }, { lightmodel: 'light9', lights: [[1]], ambient: 'x' })).plot.frames;
    expect(frame.surfaces).toEqual([{ nu: 1, nv: 1, xyz: [0, 0, 0] }]);
    for (const field of ['lightmodel', 'lights', 'ambient']) expect(frame).not.toHaveProperty(field);
  });
});

describe('malha de triângulos no .cws', () => {
  const mesh = (tri: unknown): Output => ({
    kind: 'plot',
    plot: { animated: false, frames: [{ dim: 3, surfaces: [{ nu: 0, nv: 0, xyz: [0, 0, 0, 1, 0, 0, 0, 1, 0], tri, edges: [0, 1] }], lines: [] }] },
  } as unknown as Output);
  const reopened = (out: Output) => (parse(serialize({ items: [group('p;', [out])] })).items[0] as { outputs: Output[] }).outputs;

  it('vai e volta; índices que não existem descartam o gráfico', () => {
    expect(reopened(mesh([0, 1, 2]))).toEqual([mesh([0, 1, 2])]);
    expect(reopened(mesh([0, 1, 3]))).toEqual([]);
    expect(reopened(mesh('x'))).toEqual([]);
  });
});
