/**
 * O motor (Giac em WASM) usa o tratamento de exceções com `exnref` (`try_table`), que só os
 * navegadores recentes têm. Em vez de falhar com um erro de compilação do .wasm, a página
 * confere antes, validando um módulo mínimo que usa a instrução.
 */

/** (module (func (block (try_table (catch_all 0) nop)))) */
const TRY_TABLE = new Uint8Array([
  0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, // cabeçalho
  0x01, 0x04, 0x01, 0x60, 0x00, 0x00, // tipo: () -> ()
  0x03, 0x02, 0x01, 0x00, // uma função
  0x0a, 0x0e, 0x01, 0x0c, 0x00, 0x02, 0x40, 0x1f, 0x40, 0x01, 0x02, 0x00, 0x01, 0x0b, 0x0b, 0x0b, // corpo
]);

export function supportsWasmExnref(): boolean {
  return typeof WebAssembly === 'object' && WebAssembly.validate(TRY_TABLE);
}

/** Aviso fixo no topo da página quando o navegador não roda o motor. */
export function showUnsupported(): void {
  const bar = document.createElement('div');
  bar.id = 'compat-warning';
  bar.setAttribute('role', 'alert');
  bar.textContent =
    'Este navegador não tem um recurso de WebAssembly (exceções com exnref) de que o motor de cálculo precisa. ' +
    'Atualize o Chrome, o Edge, o Firefox ou o Safari para uma versão recente; sem isso os cálculos não funcionam.';
  document.body.prepend(bar);
}
