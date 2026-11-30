/**
 * Fatoração de inteiros (`ifactor`) como o Maple mostra: cada fator entre parênteses,
 * `(2)^3 (3)^2 (5)`, para não se multiplicar de volta na tela.
 */

const PRODUCT = /^(-?)(\d+(?:\^\d+)?(?:\*\d+(?:\^\d+)?)*)$/;

/** A forma linear do Giac (`2^3*3^2*5`) em texto e LaTeX; `null` se não é um produto de fatores. */
export function showFactors(giac: string): { text: string; latex: string } | null {
  const m = PRODUCT.exec(giac.trim());
  if (!m || m[2] === '0' || m[2] === '1') return null;
  const [, sign, product] = m;
  const factors = product.split('*').map((f) => f.split('^'));
  return {
    text: sign + factors.map(([base, exp]) => `(${base})${exp ? `^${exp}` : ''}`).join('*'),
    latex: (sign ? '-' : '') + factors.map(([base, exp]) => `\\left(${base}\\right)${exp ? `^{${exp}}` : ''}`).join('\\,'),
  };
}
