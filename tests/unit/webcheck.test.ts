import { beforeAll, describe, expect, it } from 'vitest';
import { supportsWasmExnref } from '../../src/webcheck';
import { loadGiacNode } from '../helpers/giac-node';

// o carregador do Giac liga a opção exnref do V8, que o próprio motor também exige
beforeAll(async () => {
  await loadGiacNode();
});

describe('conferência do navegador', () => {
  it('o módulo mínimo com try_table é válido onde o motor roda', () => {
    expect(supportsWasmExnref()).toBe(true);
  });
});
