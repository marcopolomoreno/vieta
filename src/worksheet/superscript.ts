/**
 * Sobrescritos (², ³, ⁿ, ⁻¹) digitados ou colados numa entrada de código voltam a ser potências.
 * No Linux, com o teclado ABNT2, a tecla morta ^ seguida de 2 compõe "²" (tabela de composição do
 * X11), e `x^2` chegava ao motor como `x²`. Sem DOM (testado em tests/unit/superscript.test.ts).
 */

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿ';
const NORMAL = '0123456789+-=()n';

const RUN = new RegExp(`[${SUPERSCRIPT}]+`, 'u');

/**
 * A potência que um trecho de sobrescritos escreve. Um caractere só é o que a tecla morta compõe
 * (^ e depois 2, ou `(`, ou `-`): vale o que foi digitado, `^2`, `^(`, `^-`, e o resto vem em
 * seguida. Mais de um (texto colado) é uma potência inteira: `⁻¹` → `^(-1)`, `ⁿ⁺¹` → `^(n+1)`.
 */
function power(run: string): string {
  const plain = [...run].map((c) => NORMAL[SUPERSCRIPT.indexOf(c)]).join('');
  if (plain.length === 1) return `^${plain}`;
  return /^[0-9]+$|^[a-z]$/.test(plain) ? `^${plain}` : `^(${plain.replace(/^\((.*)\)$/, '$1')})`;
}

/**
 * Dentro de texto entre aspas ou de comentário, um sobrescrito é só um caractere (“m²”): quem vem
 * antes na mesma linha diz se é o caso.
 */
function inTextOrComment(code: string, at: number): boolean {
  const line = code.slice(code.lastIndexOf('\n', at - 1) + 1, at);
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (c === '#' && !quoted) return true;
  }
  return quoted;
}

/**
 * O primeiro trecho de sobrescritos que é código, com o que escrever no lugar. `null` se não há.
 * Chamar de novo até acabar: cada troca desloca o que vem depois.
 */
export function findSuperscript(code: string): { start: number; end: number; replacement: string } | null {
  let from = 0;
  for (;;) {
    const m = RUN.exec(code.slice(from));
    if (!m) return null;
    const start = from + m.index;
    if (!inTextOrComment(code, start)) return { start, end: start + m[0].length, replacement: power(m[0]) };
    from = start + m[0].length;
  }
}

/** Todos os sobrescritos de código trocados por potências. */
export function unsuperscript(code: string): string {
  let out = code;
  for (let hit = findSuperscript(out); hit; hit = findSuperscript(out)) {
    out = out.slice(0, hit.start) + hit.replacement + out.slice(hit.end);
  }
  return out;
}
