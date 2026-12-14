import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDataFile } from '../../src/kernel/read-file';

const context = { base: 'http://asset.localhost/', folder: 'C:\\aulas', home: 'C:\\Users\\a' };
let asked = '';

function fakeRequest(status: number, body: string) {
  return class {
    status = status;
    responseType = '';
    response = new TextEncoder().encode(body).buffer;
    open(_method: string, url: string) {
      asked = url;
    }
    send() {}
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('readDataFile', () => {
  it('pede o arquivo relativo à pasta da worksheet', () => {
    vi.stubGlobal('XMLHttpRequest', fakeRequest(200, '1 2\n'));
    expect(readDataFile('../dados.txt', context)).toBe('1 2\n');
    expect(asked).toBe(`http://asset.localhost/${encodeURIComponent('C:\\dados.txt')}`);
  });
  it('sem pasta, vale a pessoal', () => {
    vi.stubGlobal('XMLHttpRequest', fakeRequest(200, ''));
    readDataFile('dados.txt', { ...context, folder: null });
    expect(asked).toContain(encodeURIComponent('C:\\Users\\a\\dados.txt'));
  });
  it('diz o nome que o usuário escreveu quando não consegue ler', () => {
    vi.stubGlobal('XMLHttpRequest', fakeRequest(404, ''));
    expect(() => readDataFile('nao.txt', context)).toThrow('cannot be read: nao.txt');
  });
  it('na versão web avisa que não lê', () => {
    expect(() => readDataFile('a.txt', null)).toThrow('web version');
  });
});
