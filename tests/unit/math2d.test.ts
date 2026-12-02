import { describe, expect, it } from 'vitest';
import { importMw } from '../../src/formats/mw/convert';
import { math2dToInput } from '../../src/formats/mw/math2d';

// Trechos reais do atributo `display` de entradas 2D de um .mw (Maple 12), com `input-equation` vazio.
const restart = 'LUklbXJvd0c2Iy9JK21vZHVsZW5hbWVHNiJJLFR5cGVzZXR0aW5nR0koX3N5c2xpYkdGJzYmLUkjbWlHRiQ2JVEocmVzdGFydEYnLyUnaXRhbGljR1EldHJ1ZUYnLyUsbWF0aHZhcmlhbnRHUSdpdGFsaWNGJy1JI21vR0YkNi1RIjtGJy9GM1Enbm9ybWFsRicvJSZmZW5jZUdRJmZhbHNlRicvJSpzZXBhcmF0b3JHRjEvJSlzdHJldGNoeUdGPS8lKnN5bW1ldHJpY0dGPS8lKGxhcmdlb3BHRj0vJS5tb3ZhYmxlbGltaXRzR0Y9LyUnYWNjZW50R0Y9LyUnbHNwYWNlR1EmMC4wZW1GJy8lJ3JzcGFjZUdRLDAuMjc3Nzc3OGVtRicvJStleGVjdXRhYmxlR0Y9Rjk=';
const omega = 'LUklbXJvd0c2Iy9JK21vZHVsZW5hbWVHNiJJLFR5cGVzZXR0aW5nR0koX3N5c2xpYkdGJzYuLUkjbWlHRiQ2JVEnJiM5Njk7RicvJSdpdGFsaWNHUSZmYWxzZUYnLyUsbWF0aHZhcmlhbnRHUSdub3JtYWxGJy1JI21vR0YkNi1RKiZjb2xvbmVxO0YnRjIvJSZmZW5jZUdGMS8lKnNlcGFyYXRvckdGMS8lKXN0cmV0Y2h5R0YxLyUqc3ltbWV0cmljR0YxLyUobGFyZ2VvcEdGMS8lLm1vdmFibGVsaW1pdHNHRjEvJSdhY2NlbnRHRjEvJSdsc3BhY2VHUSwwLjI3Nzc3NzhlbUYnLyUncnNwYWNlR0ZJLUkjbW5HRiQ2JFEiMkYnRjItRjY2LVEnJnNkb3Q7RidGMkY5RjtGPUY/RkFGQ0ZFL0ZIUSYwLjBlbUYnL0ZLRlQtRiw2JVEnJiM5NjA7RidGL0YyRlAtRiw2JVEibUYnL0YwUSV0cnVlRicvRjNRJ2l0YWxpY0YnRlAtRiw2JVEjZnJGJ0ZmbkZobi1GNjYtUSI7RidGMkY5L0Y8RmduRj1GP0ZBRkNGRUZTRkovJStleGVjdXRhYmxlR0YxRjI=';
const varias = 'LUklbXJvd0c2Iy9JK21vZHVsZW5hbWVHNiJJLFR5cGVzZXR0aW5nR0koX3N5c2xpYkdGJzZRLUkjbWlHRiQ2JVEkcTIyRicvJSdpdGFsaWNHUSV0cnVlRicvJSxtYXRodmFyaWFudEdRJ2l0YWxpY0YnLUkjbW9HRiQ2LVEqJmNvbG9uZXE7RicvRjNRJ25vcm1hbEYnLyUmZmVuY2VHUSZmYWxzZUYnLyUqc2VwYXJhdG9yR0Y9LyUpc3RyZXRjaHlHRj0vJSpzeW1tZXRyaWNHRj0vJShsYXJnZW9wR0Y9LyUubW92YWJsZWxpbWl0c0dGPS8lJ2FjY2VudEdGPS8lJ2xzcGFjZUdRLDAuMjc3Nzc3OGVtRicvJSdyc3BhY2VHRkwtSSNtbkdGJDYkUSIyRidGOS1GNjYtUScmc2RvdDtGJ0Y5RjtGPkZARkJGREZGRkgvRktRJjAuMGVtRicvRk5GVy1GLDYlUScmIzk2MDtGJy9GMEY9RjlGUy1GUDYkUSQ1ZTZGJ0Y5LUY2Ni1RIjtGJ0Y5RjsvRj9GMUZARkJGREZGRkhGVkZNLUY2Ni1RIn5GJ0Y5RjtGPkZARkJGREZGRkhGVkZYLUYsNiVRJHExMkYnRi9GMkY1LUkmbWZyYWNHRiQ2KEYrLUYjNiVGT0YvRjIvJS5saW5ldGhpY2tuZXNzR1EiMUYnLyUrZGVub21hbGlnbkdRJ2NlbnRlckYnLyUpbnVtYWxpZ25HRl5wLyUpYmV2ZWxsZWRHRj1Gam4tRiw2JVEnJiM5Mzc7RidGZm5GOUY1LUZlbzYoLUYjNiVGK0YvRjItRiM2JS1GUDYkUSQxMDBGJ0Y5Ri9GMkZpb0ZccEZfcEZhcEZqbi1GLDYlUSNmckYnRi9GMkY1LUZQNiRRJjEwMGU2RidGOUZqbi1GLDYlUSkmIzk2OTsyMUYnRi9GMkY1Rk9GU0ZZRlMtRlA2JFEnNDAwZTEyRidGOUZqbi1GLDYlUScmIzk0ODtGJ0ZmbkY5RjVGZXEtRjY2LVEoJm1pbnVzO0YnRjlGO0Y+RkBGQkZERkZGSC9GS1EsMC4yMjIyMjIyZW1GJy9GTkZici1GLDYlUScmIzk2OTtGJ0ZmbkY5RmpuLUYsNiVRIk1GJ0YvRjJGNS1GUDYkUSM1MEYnRjlGam4tRiw2JVEiTkYnRi9GMkY1LUZQNiRRIjFGJ0Y5RlMtRlA2JFEkNGU2RidGOUZqbi8lK2V4ZWN1dGFibGVHRj1GOQ==';
const soma = 'LUklbXJvd0c2Iy9JK21vZHVsZW5hbWVHNiJJLFR5cGVzZXR0aW5nR0koX3N5c2xpYkdGJzYrLUkjbWlHRiQ2JVEpJiM5NjE7MTJGJy8lJ2l0YWxpY0dRJXRydWVGJy8lLG1hdGh2YXJpYW50R1EnaXRhbGljRictSSNtb0dGJDYtUSomY29sb25lcTtGJy9GM1Enbm9ybWFsRicvJSZmZW5jZUdRJmZhbHNlRicvJSpzZXBhcmF0b3JHRj0vJSlzdHJldGNoeUdGPS8lKnN5bW1ldHJpY0dGPS8lKGxhcmdlb3BHRj0vJS5tb3ZhYmxlbGltaXRzR0Y9LyUnYWNjZW50R0Y9LyUnbHNwYWNlR1EsMC4yNzc3Nzc4ZW1GJy8lJ3JzcGFjZUdGTC1GLDYlUScmIzkzNztGJy9GMEY9RjktRjY2LVEnJnNkb3Q7RidGOUY7Rj5GQEZCRkRGRkZIL0ZLUSYwLjBlbUYnL0ZORlctRiw2JVEkU3VtRidGL0YyLUkobWZlbmNlZEdGJDYkLUYjNjgtSSZtZnJhY0dGJDYoLUYjNigtSSNtbkdGJDYkUSIxRidGOS1GNjYtUSgmbWludXM7RidGOUY7Rj5GQEZCRkRGRkZIL0ZLUSwwLjIyMjIyMjJlbUYnL0ZORmhvLUYjNigtRiw2JVEkZXhwRidGUkY5LUZnbjYkLUYjNictRmduNiQtRiM2KS1GLDYlUSJJRidGL0YyRlMtRiw2JVEnJiM5NDg7RidGUkY5RmRvLUYsNiVRJHExMkYnRi9GMi8lK2V4ZWN1dGFibGVHRj1GOUY5RlMtRiw2JVEidEYnRi9GMkZgcUY5RjktRiw2I1EhRidGZXFGYHFGOUZlcUZgcUY5LUYjNilGanAtRjY2LVEiK0YnRjlGO0Y+RkBGQkZERkZGSEZnb0Zpb0ZncEZTRl1xRi9GMi8lLmxpbmV0aGlja25lc3NHUSIxRicvJStkZW5vbWFsaWduR1EnY2VudGVyRicvJSludW1hbGlnbkdGYnIvJSliZXZlbGxlZEdGPUZTRlxwLUZnbjYkLUYjNihGZ3BGUy1GLDYlUScmIzk2OTtGJ0ZSRjlGU0ZicUY5RjlGUy1GIzYlRlxwLUZnbjYkLUYjNihGZ3BGU0Zbc0ZTLUZhbzYkUSs1ZSYjODcyMjs5RidGOUY5RjlGOS1GNjYtUSIsRidGOUY7L0Y/RjFGQEZCRkRGRkZIRlYvRk5RLDAuMzMzMzMzM2VtRictRiw2JVEibUYnRlJGOS1GNjYtUSI9RidGOUY7Rj5GQEZCRkRGRkZIRkpGTS1GNjYtUSJ+RidGOUY7Rj5GQEZCRkRGRkZIRlZGWEZjdC1GLDYlUSJORidGUkY5RmRvLUYsNiVRIk1GJ0YvRjItRjY2LVEjLi5GJ0Y5RjtGPkZARkJGREZGRkhGZ29GWEZjdEZmdEZqcUZjdEZpdEZgcUY5RjktRjY2LVEiO0YnRjlGO0Zqc0ZARkJGREZGRkhGVkZNRmBxRjk=';

describe('math2dToInput', () => {
  it('lê instruções simples, com letras gregas e produto', () => {
    expect(math2dToInput(restart)).toBe('restart;');
    expect(math2dToInput(omega)).toBe('omega:=2*Pi*m*fr;');
  });

  it('lê frações, diferenças e várias instruções numa linha (referências de dois caracteres)', () => {
    expect(math2dToInput(varias)).toBe(
      'q22:=2*Pi*5e6; q12:=(q22)/(2);Omega:=(q22)/(100);fr:=100e6;omega21:=2*Pi*400e12;delta:=omega21-omega;M:=50;N:=1*4e6;',
    );
  });

  it('lê somatório, expoente com parênteses e menos unicode', () => {
    expect(math2dToInput(soma)).toBe(
      'rho12:=Omega*Sum((1-exp((I*delta-q12)*t))/(delta+I*q12)*exp(I*omega*t)*exp(I*omega*5e-9),m= N-M .. N+ M);',
    );
  });

  it('devolve null quando não é a serialização esperada', () => {
    expect(math2dToInput('isto não é base64 válido!')).toBeNull();
    expect(math2dToInput(btoa('xyz'))).toBeNull();
  });
});

describe('importMw com entrada 2D e modo apresentação', () => {
  const xml = (inner: string) => `<?xml version="1.0"?><Worksheet><Version major="12" minor="0"/><Presentation-Block>${inner}</Presentation-Block></Worksheet>`;
  it('lê grupos dentro de <Presentation-Block> e recupera a entrada 2D', () => {
    const src = xml(
      `<Group><Input><Text-field prompt="&gt; " style="Maple Input"><Equation executable="true" style="2D Input" input-equation="" display="${restart}">${restart}</Equation></Text-field></Input></Group>` +
        '<Group><Input><Text-field prompt="&gt; " style="Maple Input">x := 1;</Text-field></Input></Group>',
    );
    const { worksheet, stats } = importMw(src);
    const inputs = worksheet.items.map((i) => (i.kind === 'group' ? i.input : ''));
    expect(inputs).toEqual(['restart;', 'x := 1;']);
    expect(stats.skipped2d).toBe(0);
  });
});
