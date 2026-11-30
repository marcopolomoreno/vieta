import { beforeAll, describe, expect, it } from 'vitest';
import { Engine, type Output } from '../../src/kernel/engine';
import { thinTrajectory } from '../../src/plot/build';
import type { Plot2D } from '../../src/plot/types';
import { loadGiacNode } from '../helpers/giac-node';

describe('dsolve numérico além dos 1000 passos do odesolve do Giac', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(`restart; ${src}`).map((o: Output) => ('text' in o ? o.text : o.kind));
  /** Valores numéricos de `[t = .., x(t) = .., ...]`. */
  const values = (text: string) => [...text.matchAll(/=(-?[\d.]+(?:e-?\d+)?)/g)].map((m) => Number(m[1]));
  const oscillator = 's := dsolve({diff(x(t),t,t)=-x(t), x(0)=1, D(x)(0)=0}, x(t), numeric):';

  it('um intervalo longo, em qualquer ordem e nos dois sentidos', () => {
    const out = texts(`${oscillator} s(20); s(100); s(50); s(-30);`);
    expect(out).toHaveLength(4);
    [20, 100, 50, -30].forEach((t, i) => {
      const [at, x, v] = values(out[i]);
      expect(at).toBe(t);
      expect(x).toBeCloseTo(Math.cos(t), 6);
      expect(v).toBeCloseTo(-Math.sin(t), 6);
    });
  });

  it('um sistema rígido (relaxação rápida) chega ao fim', () => {
    const [out] = texts('s := dsolve({diff(y(t),t)=-1000*(y(t)-cos(t)), y(0)=0}, y(t), numeric): s(10);');
    expect(values(out)[1]).toBeCloseTo(Math.cos(10) + Math.sin(10) / 1000, 5);
  });

  it('numa singularidade o erro diz até onde foi', () => {
    const out = texts('s := dsolve({diff(y(t),t)=y(t)^2, y(0)=1}, y(t), numeric): s(0.5); s(2);');
    expect(out[0]).toBe('[t=0.5,y(t)=2.0]');
    expect(out[1]).toMatch(/^Error, \(in dsolve\/numeric\) cannot evaluate the solution further right of 0\.999\d*, probably a singularity$/);
  });

  const curves = (src: string) => {
    const out = engine.evaluate(`restart; with(plots): with(DEtools): ${src}`).at(-1) as Extract<Output, { kind: 'plot' }>;
    return (out.plot.frames[0] as Plot2D).curves;
  };

  it('odeplot e plot desenham o intervalo todo', () => {
    for (const src of [`${oscillator} odeplot(s, [t, x(t)], 0..100);`, `${oscillator} plot('rhs(s(t)[2])', t=0..100);`]) {
      const { xy } = curves(src)[0];
      expect(xy.at(-2)).toBe(100);
      expect(xy.at(-1)).toBeCloseTo(Math.cos(100), 4);
    }
  });

  it('a curva do DEplot termina na singularidade', () => {
    const xy = curves('DEplot(diff(y(x),x)=y(x)^2, y(x), x=0..2, [[y(0)=1]], arrows=NONE);')[0].xy;
    expect(xy.at(-2)).toBeLessThan(1);
    expect(xy.at(-2)).toBeGreaterThan(0.999);
  });

  it('trajetórias com muitos passos são afinadas sem perder a forma', () => {
    const pts = Array.from({ length: 50001 }, (_, i): [number, number[]] => {
      const t = i / 5000;
      return [t, [1 - Math.exp(-1000 * t), 1]];
    });
    const out = thinTrajectory(pts);
    expect(out.length).toBeLessThan(3000);
    expect([out[0], out.at(-1)]).toEqual([pts[0], pts.at(-1)]);
    // o transitório rápido do começo continua desenhado
    expect(out.filter(([t]) => t < 0.002).length).toBeGreaterThan(8);
    expect(thinTrajectory(pts.slice(0, 100))).toHaveLength(100);
  });
});

describe('dsolve numérico sem a lista das funções e com o sistema em variáveis', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const last = (src: string) => {
    const out = engine.evaluate(`restart; ${src}`).at(-1)!;
    return 'text' in out ? out.text : out.kind;
  };

  it('as funções saem das derivadas, em ordem alfabética', () => {
    expect(last('s := dsolve({diff(y(t),t)=y(t), y(0)=1}, numeric): s(1);')).toBe('[t=1.0,y(t)=2.718281828]');
    expect(last('s := dsolve({diff(x(u),u,u)=0, x(0)=1, D(x)(0)=2}, numeric): s(1);')).toBe('[u=1.0,x(u)=3.0,diff(x(u),u)=2.0]');
    expect(last('s := dsolve({diff(x(t),t)=v(t), diff(v(t),t)=-x(t), x(0)=1, v(0)=0}, type=numeric): s(1);'))
      .toBe('[t=1.0,v(t)=-0.8414709848,x(t)=0.5403023059]');
  });

  it('x(0) é condição inicial, escrito no dsolve ou guardado numa variável', () => {
    expect(last('s := dsolve({diff(x(t),t,t)=-x(t), x(0)=1, D(x)(0)=0}, numeric): s(1);'))
      .toBe('[t=1.0,x(t)=0.5403023059,diff(x(t),t)=-0.8414709848]');
    expect(last('s := dsolve({diff(x(t),t)=-x(t)} union {x(0)=2}, numeric): s(0);')).toBe('[t=0.0,x(t)=2.0]');
    const stored = 'eq := diff(x(t),t,t)=-x(t): ic := x(0)=1, D(x)(0)=0:';
    for (const vars of ['', 'x(t), ']) {
      expect(last(`${stored} s := dsolve({eq, ic}, ${vars}numeric): s(1);`)).toContain('x(t)=0.5403023059');
    }
    expect(last('ic := y(0)=1, D(y)(0)=0, (D@@2)(y)(0)=2: s := dsolve({diff(y(t),t,t,t)=0, ic}, numeric): s(1);'))
      .toBe('[t=1.0,y(t)=2.0,diff(y(t),t)=2.0,diff(y(t),t,2)=2.0]');
  });

  it('equações e condições guardadas em variáveis, com ou sem a lista', () => {
    const eqs = 'eq := diff(y(t),t)=-y(t): ic := y(0)=2:';
    for (const vars of ['', 'y(t), ']) {
      expect(last(`${eqs} s := dsolve({eq, ic}, ${vars}numeric): s(1);`)).toBe('[t=1.0,y(t)=0.7357588823]');
    }
    expect(last('sys := {diff(z(t),t)=-y(t), diff(y(t),t)=z(t)}: ics := {y(0)=1, z(0)=0}: s := dsolve(sys union ics, numeric): s(1);'))
      .toBe('[t=1.0,y(t)=0.5403023059,z(t)=-0.8414709848]');
    expect(last('sys := diff(y(t),t,t)=-y(t), y(0)=1, D(y)(0)=0: s := dsolve({sys}, numeric): s(1);'))
      .toBe('[t=1.0,y(t)=0.5403023059,diff(y(t),t)=-0.8414709848]');
    expect(last('V := [x(t), v(t)]: s := dsolve({diff(x(t),t)=v(t), diff(v(t),t)=-x(t), x(0)=1, v(0)=0}, V, numeric): s(1);'))
      .toBe('[t=1.0,x(t)=0.5403023059,v(t)=-0.8414709848]');
  });

  it('listprocedure e eventos também sem a lista', () => {
    expect(last('s := dsolve([diff(a(u),u)=1, a(0)=1], numeric, output=listprocedure): A := subs(s, a(u)): A(1);')).toBe('2.0');
    expect(last('s := dsolve({diff(y(t),t)=1, y(0)=0}, numeric, events=[[y(t)=2, halt]]): s(1);')).toBe('[t=1.0,y(t)=1.0]');
  });

  it('o que não dá para entender é apontado', () => {
    const error = (src: string) => last(src).replace('Error, (in dsolve/numeric) ', '');
    expect(error('dsolve({y(0)=1}, numeric);')).toBe('no derivative of an unknown function was found');
    expect(error('dsolve({diff(y(t),t)=z(s), diff(z(s),s)=1}, numeric);')).toBe('the unknown functions must depend on one and the same variable');
    expect(error('dsolve({diff(y(t),t)=1, y(0)=0, z(0)=2}, numeric);')).toBe('invalid initial condition for z');
    expect(error('dsolve({diff(y(t),t)=1, y(0)=0, y(t)+z(t)=1}, numeric);')).toBe('invalid equation or initial condition: y(t)+z(t)=1');
  });
});

describe('eventos no dsolve numérico', () => {
  let engine: Engine;
  beforeAll(async () => {
    engine = new Engine(await loadGiacNode());
  });
  const texts = (src: string) => engine.evaluate(`restart; ${src}`).map((o: Output) => ('text' in o ? o.text : o.kind));
  const values = (text: string) => [...text.matchAll(/=(-?[\d.]+(?:e-?\d+)?)/g)].map((m) => Number(m[1]));
  const fall = (events: string) => `s := dsolve({diff(x(t),t,t)=-9.8, x(0)=10, D(x)(0)=0}, x(t), numeric, events=[${events}]):`;
  const ball = fall('[x(t)=0, diff(x(t),t)=-0.9*diff(x(t),t)]');
  const landing = Math.sqrt(10 / 4.9);
  const near = (text: string, expected: number[]) => values(text).forEach((v, i) => expect(v).toBeCloseTo(expected[i], 6));

  it('halt para a solução, avisa e devolve o instante do evento', () => {
    const out = texts(`${fall('[x(t)=0, halt]')} s(1); s(5); s(1.2);`);
    near(out[0], [1, 5.1, -9.8]);
    expect(out[1]).toMatch(/^Warning, cannot evaluate the solution further right of 1\.42857\d*, event #1 triggered a halt$/);
    near(out[2], [landing, 0, -9.8 * landing]);
    near(out[3], [1.2, 10 - 4.9 * 1.44, -9.8 * 1.2]);
  });

  it('a bola quica: a velocidade muda de sinal em cada toque, em qualquer instante pedido', () => {
    const up = 0.9 * 9.8 * landing;
    const dt = 2 - landing;
    const out = texts(`${ball} s(2); s(27);`);
    near(out[0], [2, up * dt - 4.9 * dt * dt, up - 9.8 * dt]);
    // depois de 50 toques a bola ainda está sobre o chão
    const [, x] = values(out[1]);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThan(0.01);
  });

  it('quando os toques se acumulam sai um erro, em vez de a bola atravessar o chão', () => {
    const [out] = texts(`${ball} s(40);`);
    expect(out).toMatch(/^Error, \(in dsolve\/numeric\) the events accumulate near 27\.14\d*$/);
  });

  it('evento no tempo, vários eventos e halt em outro', () => {
    const out = texts('s := dsolve({diff(y(t),t)=1, y(0)=0}, y(t), numeric, events=[[t=1, y(t)=y(t)+10], [y(t)=15, halt]]): s(0.5); s(2); s(100);');
    expect(out).toEqual(['[t=0.5,y(t)=0.5]', '[t=2.0,y(t)=12.0]', 'Warning, cannot evaluate the solution further right of 5.0, event #2 triggered a halt', '[t=5.0,y(t)=15.0]']);
  });

  it('várias mudanças usam o estado de antes do evento; para trás também', () => {
    const swap = 's := dsolve({diff(x(t),t)=y(t), diff(y(t),t)=-x(t), x(0)=1, y(0)=0}, {x(t),y(t)}, numeric, events=[[x(t), [x(t)=0, y(t)=-y(t)]]]):';
    near(texts(`${swap} s(3);`)[0], [3, Math.sin(3 - Math.PI / 2), Math.cos(3 - Math.PI / 2)]);
    const back = texts('s := dsolve({diff(y(t),t)=-y(t), y(0)=1}, y(t), numeric, events=[[y(t)=2, halt]]): s(-3);');
    near(back[1], [-Math.LN2, 2]);
  });

  it('odeplot desenha os toques e para num halt', () => {
    const xy = (src: string) => {
      const out = engine.evaluate(`restart; with(plots): ${src}`).at(-1) as Extract<Output, { kind: 'plot' }>;
      return (out.plot.frames[0] as Plot2D).curves[0].xy;
    };
    const bounces = xy(`${ball} odeplot(s, [t, x(t)], 0..10);`);
    expect(bounces.at(-2)).toBe(10);
    expect(Math.min(...bounces.filter((_, i) => i % 2 === 1))).toBeGreaterThan(-1e-6);
    expect(xy(`${fall('[x(t)=0, halt]')} odeplot(s, [t, x(t)], 0..3);`).at(-2)).toBeCloseTo(landing, 5);
  });

  it('o que não é aceito dá erro', () => {
    expect(texts('s := dsolve({diff(y(t),t)=1, y(0)=0}, y(t), numeric, events=[[[t, y(t)>0], halt]]);')).toEqual([
      'Error, (in dsolve/numeric) this kind of event is not supported',
    ]);
    expect(texts('s := dsolve({diff(y(t),t)=1, y(0)=0}, y(t), numeric, events=[[t=1, diff(y(t),t)=2]]);')[0]).toContain('an event can only change');
  });
});
