/**
 * Converte um .mw (worksheet XML do Maple moderno) numa worksheet do Vieta: seções, texto e
 * entradas 1D. As saídas guardadas são ignoradas, porque a worksheet é reexecutada.
 *
 * Estrutura relevante:
 *   <Worksheet><Version major="2020" minor="2"/>
 *     <Section collapsed="true"><Title><Text-field style="Heading 1">Título</Text-field></Title> ...
 *     <Group><Input><Text-field prompt="&gt; " style="Maple Input">código</Text-field></Input>
 *            <Output>...</Output></Group>
 *     <Group><Input><Text-field style="Text">parágrafo</Text-field></Input></Group>
 *
 * O texto vem com escapes do Maple: bytes UTF-8 em octal (`\303\247` = ç) e `\134` = `\`.
 */
import { type Item, type Section, type Worksheet, group, para, section } from '../../worksheet/model';
import { math2dToInput } from './math2d';
import { type XmlElement, elements, parseXml } from './xml';

export interface MwImport {
  worksheet: Worksheet;
  /** Versão declarada no arquivo, ex.: "2020.2". */
  version: string;
  stats: { sections: number; groups: number; texts: number; skipped2d: number };
}

export function importMw(source: string): MwImport {
  const doc = parseXml(source);
  const ws = elements(doc, 'Worksheet')[0];
  if (!ws) throw new Error('não é uma worksheet .mw (falta <Worksheet>)');
  const v = elements(ws, 'Version')[0]?.attrs;
  const version = v ? [v.major, v.minor].filter(Boolean).join('.') : '?';
  const stats = { sections: 0, groups: 0, texts: 0, skipped2d: 0 };

  function convertList(parent: XmlElement): Item[] {
    return elements(parent).flatMap((el) => {
      switch (el.name) {
        case 'Section': return [convertSection(el)];
        case 'Group': return convertGroup(el);
        // modo apresentação: os grupos ficam dentro de <Presentation-Block>
        case 'Presentation-Block': return convertList(el);
        default: return [];
      }
    });
  }

  function convertSection(el: XmlElement): Section {
    stats.sections++;
    const title = elements(el, 'Title')[0];
    const s = section(title ? fieldText(title).replace(/\s+/g, ' ').trim() : '', convertList(el));
    s.collapsed = el.attrs.collapsed === 'true';
    return s;
  }

  function convertGroup(el: XmlElement): Item[] {
    const items: Item[] = [];
    const lines: string[] = [];
    for (const input of elements(el, 'Input')) {
      for (const f of elements(input, 'Text-field')) {
        if (isCode(f)) lines.push(codeText(f));
        else {
          const text = fieldText(f);
          if (text.trim() !== '') {
            items.push(para(text));
            stats.texts++;
          }
        }
      }
    }
    // um grupo de entrada vazio também é mantido: no Maple ele marca um prompt "> " livre
    if (lines.length > 0) {
      items.push(group(lines.join('\n')));
      stats.groups++;
    }
    // seções dentro de grupos não existem no .mw, mas grupos aninhados aparecem às vezes
    for (const inner of elements(el, 'Group')) items.push(...convertGroup(inner));
    return items;
  }

  /** Entrada: tem prompt ou estilo de entrada (`Maple Input`, `2D Input`). */
  const isCode = (f: XmlElement) => f.attrs.prompt !== undefined || /Input/.test(f.attrs.style ?? '');

  /** Código de um campo de entrada; entradas 2D usam a forma linear guardada, se houver. */
  function codeText(f: XmlElement): string {
    return f.children
      .map((c) => {
        if (typeof c === 'string') return c;
        if (c.name === 'Equation') {
          const linear = c.attrs['input-equation'];
          if (linear) return linear;
          // sem a forma linear (entrada 2D): decodifica a serialização interna do Maple
          const decoded = c.attrs.display ? math2dToInput(c.attrs.display) : null;
          if (decoded !== null) return decoded;
          if (linear !== undefined && c.attrs.display === undefined) return linear;
          stats.skipped2d++;
          return '# (entrada 2D que não foi possível importar)';
        }
        return codeText(c); // <Font> e afins
      })
      .map(unescapeMaple)
      .join('');
  }

  const items = convertList(ws);
  return { worksheet: { items: items.length > 0 ? items : [group()] }, version, stats };
}

/** Texto corrido de um campo (título, parágrafo); matemática em linha vira a forma linear. */
function fieldText(el: XmlElement): string {
  return unescapeMaple(
    el.children
      .map((c) => {
        if (typeof c === 'string') return c;
        if (c.name === 'Equation') return c.attrs['input-equation'] || (c.attrs.display ? math2dToInput(c.attrs.display) : null) || '';
        return fieldText(c);
      })
      .join(''),
  );
}

/** `\303\247` (bytes UTF-8 em octal) → ç; `\134` → `\`. */
export function unescapeMaple(s: string): string {
  return s.replace(/(?:\\[0-7]{3})+/g, (run) => {
    const bytes = new Uint8Array(run.length / 4);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(run.slice(i * 4 + 1, i * 4 + 4), 8);
    return new TextDecoder('utf-8').decode(bytes);
  });
}
