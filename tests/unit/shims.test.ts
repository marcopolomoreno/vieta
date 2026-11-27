/**
 * Testes de ouro: cada exemplo da tabela de shims roda no Giac real (em Node) pelo Engine,
 * e a última saída tem de bater com a forma linear esperada do Maple.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SHIMS } from '../../src/compat/shims';
import { Engine, type Output } from '../../src/kernel/engine';
import { loadGiacNode } from '../helpers/giac-node';

let engine: Engine;
beforeAll(async () => {
  engine = new Engine(await loadGiacNode());
});

const lastText = (out: Output[]): string => {
  const last = out.at(-1);
  if (!last) return '';
  if (last.kind === 'error') return `ERRO: ${last.text}`;
  return last.text.replace(/^.*? := /, '');
};

describe.each(SHIMS.map((s) => [s.maple, s] as const))('shim %s', (_name, shim) => {
  it.each(shim.examples)('%s → %s', (input, expected) => {
    engine.evaluate('restart;');
    expect(lastText(engine.evaluate(input))).toBe(expected);
  });
});
