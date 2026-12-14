import { describe, expect, it } from 'vitest';
import { TabList, tabLabels } from '../../src/tabs';

const list = (...xs: string[]) => {
  const t = new TabList<string>();
  for (const x of xs) t.add(x);
  return t;
};

describe('TabList', () => {
  it('acrescenta logo depois da ativa e ativa a nova', () => {
    const t = list('a', 'b', 'c');
    expect(t.items).toEqual(['a', 'b', 'c']);
    t.select(0);
    t.add('d');
    expect(t.items).toEqual(['a', 'd', 'b', 'c']);
    expect(t.active).toBe('d');
  });

  it('fechando a ativa, ativa a da direita; sendo a última, a da esquerda', () => {
    const t = list('a', 'b', 'c');
    t.select(1);
    t.remove(1);
    expect(t.active).toBe('c');
    t.remove(1);
    expect(t.active).toBe('a');
    t.remove(0);
    expect(t.size).toBe(0);
    expect(t.active).toBeUndefined();
  });

  it('fechando outra aba, a ativa continua a mesma', () => {
    const t = list('a', 'b', 'c');
    t.select(2);
    t.remove(0);
    expect(t.active).toBe('c');
    t.select(0);
    t.remove(1);
    expect(t.active).toBe('b');
  });

  it('ciclo dá a volta nos dois sentidos', () => {
    const t = list('a', 'b', 'c');
    t.cycle(1);
    expect(t.active).toBe('a');
    t.cycle(-1);
    expect(t.active).toBe('c');
    expect(list('a').cycle(1)).toBe(false);
  });

  it('select fora do intervalo não muda nada', () => {
    const t = list('a', 'b');
    expect(t.select(5)).toBe(false);
    expect(t.select(-1)).toBe(false);
    expect(t.active).toBe('b');
  });

  it('mover mantém a mesma aba ativa', () => {
    const t = list('a', 'b', 'c');
    t.select(0);
    t.move(0, 2);
    expect(t.items).toEqual(['b', 'c', 'a']);
    expect(t.active).toBe('a');
    t.move(1, 0);
    expect(t.items).toEqual(['c', 'b', 'a']);
    expect(t.active).toBe('a');
  });
});

describe('tabLabels', () => {
  it('nome do arquivo, ou o nome sem arquivo', () => {
    expect(tabLabels([{ path: '/u/x/notas.cws', fallback: '' }, { path: null, fallback: 'Sem título (2)' }])).toEqual([
      'notas.cws',
      'Sem título (2)',
    ]);
  });

  it('mesmo nome em pastas diferentes ganha a pasta', () => {
    expect(
      tabLabels([
        { path: '/u/fisica/notas.cws', fallback: '' },
        { path: '/u/calculo/notas.cws', fallback: '' },
        { path: '/u/calculo/outra.cws', fallback: '' },
      ]),
    ).toEqual(['notas.cws — fisica', 'notas.cws — calculo', 'outra.cws']);
  });
});

describe('rótulos das abas no Windows', () => {
  it('mostra o nome do arquivo e desempata pela pasta', () => {
    const name = (path: string) => ({ path, fallback: '' });
    expect(tabLabels([name('C:\\aulas\\notas.vws')])).toEqual(['notas.vws']);
    expect(tabLabels([name('C:\\fisica\\notas.vws'), name('\\\\srv\\calculo\\notas.vws')])).toEqual(['notas.vws — fisica', 'notas.vws — calculo']);
  });
});
