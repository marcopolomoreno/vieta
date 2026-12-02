/**
 * Entrada 2D do Maple (`<Equation style="2D Input" display="…">`): o `.mw` guarda a fórmula num
 * texto base64 que é a serialização interna do Maple (a do `%m`) de uma árvore estilo MathML
 * (`Typesetting:-mrow(Typesetting:-mi("x"), …)`). Quando o campo `input-equation` vem vazio, é o
 * único jeito de recuperar o código digitado. Aqui lemos essa serialização e a convertemos em
 * texto de entrada (1D).
 *
 * Formato (descoberto por engenharia reversa; confere com todos os exemplos do corpus):
 *   `-` função: nome, depois a sequência de argumentos      `6`+n  sequência (n+1 em `code-33`)
 *   `/` equação `a = b`                                       `7`+n  lista
 *   `%` nome: tamanho, letras, `G`                            `I`    nome com atributos: como `%`, e um objeto
 *   `Q` texto: tamanho, letras, e um objeto de atributos      `F`    referência a um objeto já lido
 * Tamanhos e contagens são `código - 33`. Todo objeto composto entra numa tabela, na ordem em que
 * começa (1, 2, 3…); `F` aponta para essa tabela. Referências grandes usam dois caracteres: o
 * primeiro é o dígito baixo (`código - 33`) e o segundo (`n`…`z`) o alto: `baixo + 16*(alto-'n') - 10`.
 */

export interface Node {
  kind: 'fn' | 'seq' | 'eq' | 'name' | 'str' | 'missing';
  name?: string;
  text?: string;
  kids: Node[];
}

class FormatError extends Error {}

const HIGH_BASE = 16;
const HIGH_OFFSET = -26;

export function parseInert(s: string): Node {
  let i = 0;
  const table: Node[] = [];
  const num = (): number => {
    if (i >= s.length) throw new FormatError('fim inesperado');
    return s.charCodeAt(i++) - 33;
  };
  const node = (kind: Node['kind']): Node => {
    const n: Node = { kind, kids: [] };
    table.push(n);
    return n;
  };
  function obj(): Node {
    const c = s[i++];
    switch (c) {
      case '-': {
        const n = node('fn');
        n.kids.push(obj(), obj());
        return n;
      }
      case '6':
      case '7': {
        const n = node('seq');
        for (let k = num() - 1; k > 0; k--) n.kids.push(obj());
        return n;
      }
      case '/': {
        const n = node('eq');
        n.kids.push(obj(), obj());
        return n;
      }
      case '%':
      case 'I': {
        const n = node('name');
        const len = num();
        n.name = s.slice(i, i + len);
        i += len;
        if (s[i++] !== 'G') throw new FormatError('nome sem G');
        if (c === 'I') n.kids.push(obj());
        return n;
      }
      case 'Q': {
        const n = node('str');
        const len = num();
        n.text = s.slice(i, i + len);
        i += len;
        n.kids.push(obj());
        return n;
      }
      case 'F': {
        let r = num();
        const high = s.charCodeAt(i) - 110; // 'n'
        if (high >= 0 && high < 12) {
          r += HIGH_BASE * (high + 1) + HIGH_OFFSET;
          i++;
        }
        return table[r - 1] ?? { kind: 'missing', kids: [] };
      }
      default:
        throw new FormatError(`marca desconhecida "${c}"`);
    }
  }
  const root = obj();
  if (i !== s.length) throw new FormatError('sobrou texto');
  return root;
}

// ---- árvore MathML → texto de entrada

const ENTITIES: Record<string, string> = {
  uminus0: '-', coloneq: ':=', sdot: '*', middot: '*', times: '*', minus: '-', plus: '+', InvisibleTimes: '*', it: '*',
  ApplyFunction: '', af: '', InvisibleComma: ',', ic: ',', lt: '<', gt: '>', le: '<=', leq: '<=', ge: '>=', geq: '>=',
  ne: '<>', neq: '<>', rarr: '->', rightarrow: '->', Rightarrow: '=>', equals: '=', infin: 'infinity', ExponentialE: 'exp(1)',
  ImaginaryI: 'I', pm: '&+-', sim: '~', lbrace: '{', rbrace: '}', lbrack: '[', rbrack: ']', amp: '&', quot: '"', apos: "'",
  nbsp: ' ', hellip: '..', ThinSpace: ' ', ThickSpace: ' ', NoBreak: '', colon: ':', semi: ';', comma: ',', period: '.',
  excl: '!', quest: '?', lpar: '(', rpar: ')', ast: '*', sol: '/', bsol: '\\', Hat: '^', lowbar: '_', percnt: '%', num: '#',
  verbar: '|', vert: '|', dollar: '$', commat: '@',
};

const GREEK: Record<string, string> = {
  α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', ι: 'iota', κ: 'kappa',
  λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', ο: 'omicron', π: 'Pi', ρ: 'rho', ς: 'sigma', σ: 'sigma', τ: 'tau', υ: 'upsilon',
  φ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', ϑ: 'theta', ϕ: 'phi', ϖ: 'Pi', ϱ: 'rho', ϵ: 'epsilon',
  Α: 'Alpha', Β: 'Beta', Γ: 'Gamma', Δ: 'Delta', Ε: 'Epsilon', Ζ: 'Zeta', Η: 'Eta', Θ: 'Theta', Ι: 'Iota', Κ: 'Kappa',
  Λ: 'Lambda', Μ: 'Mu', Ν: 'Nu', Ξ: 'Xi', Ο: 'Omicron', Π: 'Pi', Ρ: 'Rho', Σ: 'Sigma', Τ: 'Tau', Υ: 'Upsilon',
  Φ: 'Phi', Χ: 'Chi', Ψ: 'Psi', Ω: 'Omega',
};

/** `&#969;` → ω, `&coloneq;` → `:=`; o `~` do Maple é espaço. */
function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, e: string) => {
    if (e.startsWith('#x')) return String.fromCodePoint(parseInt(e.slice(2), 16));
    if (e.startsWith('#')) return String.fromCodePoint(Number(e.slice(1)));
    return ENTITIES[e] ?? whole;
  });
}

const greekNames = (s: string): string => [...s].map((c) => GREEK[c] ?? c).join('');

/** Junta pedaços sem colar duas palavras. */
function join(parts: string[]): string {
  let out = '';
  for (const p of parts) {
    if (p === '') continue;
    if (/[\w.]$/.test(out) && /^[\w.]/.test(p)) out += ' ';
    out += p;
  }
  return out;
}

function toText(n: Node): string {
  if (n.kind !== 'fn') return '';
  const element = n.kids[0]?.name ?? '';
  const args = n.kids[1]?.kids ?? [];
  const children = args.filter((a) => a.kind === 'fn');
  const text = decodeEntities(args.find((a) => a.kind === 'str')?.text ?? '');
  const attr = (key: string): string | undefined => {
    const e = args.find((a) => a.kind === 'eq' && a.kids[0]?.name === key);
    return e?.kids[1]?.text;
  };
  const c = children.map(toText);
  switch (element) {
    case 'mi': return greekNames(text.replace(/~/g, ' ').trim());
    case 'mn': return text;
    case 'mo': return text === '~' ? ' ' : text;
    case 'ms': return `"${text.replace(/~/g, ' ')}"`;
    case 'mtext': return text.replace(/~/g, ' ');
    case 'mspace': return ' ';
    case 'mrow': case 'mstyle': case 'mpadded': case 'mphantom': return join(c);
    case 'mfrac': return `(${c[0]})/(${c[1]})`;
    case 'msqrt': return `sqrt(${join(c)})`;
    case 'mroot': return `(${c[0]})^(1/(${c[1]}))`;
    case 'msup': return `${c[0]}^(${c[1]})`;
    case 'msub': return `${c[0]}__${c[1]}`;
    case 'msubsup': return `${c[0]}__${c[1]}^(${c[2]})`;
    case 'mfenced': {
      const open = decodeEntities(attr('open') ?? '(');
      const close = decodeEntities(attr('close') ?? ')');
      const sep = decodeEntities(attr('separators') ?? ',');
      return open + c.join(sep) + close;
    }
    case 'munder': case 'mover': case 'munderover': return c.join(' ');
    default: return join(c);
  }
}

/** Texto de entrada de uma fórmula 2D, ou `null` se o formato não for entendido. */
export function math2dToInput(display: string): string | null {
  try {
    const raw = atob(display.replace(/\s+/g, ''));
    const text = toText(parseInert(raw)).replace(/\u2212/g, '-').replace(/[ \t]+/g, ' ').trim();
    return text;
  } catch {
    return null;
  }
}
