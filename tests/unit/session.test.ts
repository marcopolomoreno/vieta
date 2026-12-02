import { describe, expect, it } from 'vitest';
import { parseSession, sessionOf } from '../../src/session';

describe('sessão anterior', () => {
  it('guarda só as abas com arquivo, sem repetir, e a que estava na frente', () => {
    expect(sessionOf(['/a/x.vws', null, '/a/y.mws', '/a/x.vws', 'web:1/z.vws'], '/a/y.mws')).toEqual({
      paths: ['/a/x.vws', '/a/y.mws'],
      active: '/a/y.mws',
    });
  });

  it('aba da frente sem arquivo (ou fechada) não vira ativa', () => {
    expect(sessionOf(['/a/x.vws'], null).active).toBeNull();
    expect(sessionOf(['/a/x.vws'], '/outra.vws').active).toBeNull();
  });

  it('lê o que guardou e ignora o que for estranho', () => {
    const s = sessionOf(['/a/x.vws', '/a/y.vws'], '/a/y.vws');
    expect(parseSession(JSON.stringify(s))).toEqual(s);
    expect(parseSession(null)).toEqual({ paths: [], active: null });
    expect(parseSession('não é json')).toEqual({ paths: [], active: null });
    expect(parseSession('{"paths":"x"}')).toEqual({ paths: [], active: null });
    expect(parseSession('{"paths":["/a.vws",3,""],"active":"/b.vws"}')).toEqual({ paths: ['/a.vws'], active: null });
  });
});
