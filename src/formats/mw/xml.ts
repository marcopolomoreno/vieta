/**
 * Leitor de XML mínimo, sem dependências (roda no worker, na UI e em Node): elementos,
 * atributos, texto, entidades, comentários e CDATA. Basta para os .mw, que são XML gerado
 * por máquina e bem formado.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
export type XmlNode = XmlElement | string;

export class XmlError extends Error {}

const TOKEN =
  /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|[^<]+|</g;
const ATTR = /([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export function parseXml(src: string): XmlElement {
  const root: XmlElement = { name: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  for (const m of src.matchAll(TOKEN)) {
    const [tok, cdata, close, name, attrText, selfClose] = m;
    const top = stack[stack.length - 1];
    if (cdata !== undefined) top.children.push(cdata);
    else if (name !== undefined) {
      if (close) {
        if (top.name !== name) throw new XmlError(`</${name}> fecha <${top.name}>`);
        stack.pop();
      } else {
        const attrs: Record<string, string> = {};
        for (const a of (attrText ?? '').matchAll(ATTR)) attrs[a[1]] = decodeEntities(a[2] ?? a[3] ?? '');
        const el: XmlElement = { name, attrs, children: [] };
        top.children.push(el);
        if (!selfClose) stack.push(el);
      }
    } else if (tok === '<') throw new XmlError('"<" solto');
    else if (!tok.startsWith('<')) top.children.push(decodeEntities(tok));
  }
  if (stack.length > 1) throw new XmlError(`<${stack[stack.length - 1].name}> não foi fechado`);
  return root;
}

const NAMED: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
    return NAMED[e] ?? whole;
  });
}

export const elements = (el: XmlElement, name?: string): XmlElement[] =>
  el.children.filter((c): c is XmlElement => typeof c !== 'string' && (name === undefined || c.name === name));

/** Todo o texto dentro do elemento, em ordem. */
export function textContent(el: XmlNode): string {
  return typeof el === 'string' ? el : el.children.map(textContent).join('');
}
