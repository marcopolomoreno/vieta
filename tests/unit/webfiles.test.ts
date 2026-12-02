import { afterEach, describe, expect, it, vi } from 'vitest';
import { askFileName } from '../../src/webfiles';

const answer = (v: string | null) => vi.stubGlobal('window', { prompt: () => v });
afterEach(() => vi.unstubAllGlobals());

describe('askFileName (salvar no navegador sem gravação direta)', () => {
  it('cancelar devolve null', () => {
    answer(null);
    expect(askFileName('a.vws', 'vws')).toBeNull();
  });
  it('acrescenta a extensão que faltar', () => {
    answer('aula 3');
    expect(askFileName('a.vws', 'vws')).toBe('aula 3.vws');
  });
  it('mantém a extensão digitada, em qualquer caixa', () => {
    answer('Notas.VWS');
    expect(askFileName('a.vws', 'vws')).toBe('Notas.VWS');
  });
  it('troca caracteres que não valem em nomes de arquivo', () => {
    answer('a/b:c');
    expect(askFileName('a.vws', 'vws')).toBe('a-b-c.vws');
  });
  it('nome vazio volta ao sugerido', () => {
    answer('  ');
    expect(askFileName('a.vws', 'vws')).toBe('a.vws');
  });
});
