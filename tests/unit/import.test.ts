import { describe, expect, it } from 'vitest';
import { serialize } from '../../src/formats/cws';
import { WORKSHEET_FILE, openWorksheet } from '../../src/formats/import';
import { emptyWorksheet } from '../../src/worksheet/model';

describe('extensões das worksheets', () => {
  it('.vws é o formato próprio e o .cws antigo ainda é reconhecido', () => {
    for (const name of ['a.vws', 'a.VWS', 'a.cws', 'a.mws', 'a.mw']) expect(WORKSHEET_FILE.test(name), name).toBe(true);
    expect(WORKSHEET_FILE.test('a.txt')).toBe(false);
  });

  it('abre o mesmo JSON com .vws ou .cws', () => {
    const text = serialize(emptyWorksheet());
    expect(openWorksheet('x.vws', text).format).toBe('cws');
    expect(openWorksheet('x.cws', text).format).toBe('cws');
  });
});
