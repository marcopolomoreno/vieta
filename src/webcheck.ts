/**
 * O motor (Giac em WASM) usa o tratamento de exceções com `exnref` (`try_table`), que só os
 * navegadores recentes têm. Em vez de falhar com um erro de compilação do .wasm, a página (e o
 * app, que usa o WebView do sistema) confere antes, validando um módulo mínimo que usa a instrução.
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

/** O que dizer a quem não tem o recurso: depende de ser o app (e em qual sistema) ou o site. */
export function unsupportedMessage(inApp: boolean, userAgent: string): string {
  const missing = 'um recurso de WebAssembly (exceções com exnref) de que o motor de cálculo precisa';
  if (!inApp) {
    return `Este navegador não tem ${missing}. Atualize o Chrome, o Edge, o Firefox ou o Safari para uma versão recente; sem isso os cálculos não funcionam.`;
  }
  if (userAgent.includes('Windows')) {
    return `O Microsoft Edge WebView2 deste computador é antigo e não tem ${missing} (presente a partir da versão 137). Atualize o WebView2 Runtime, pelo Windows Update ou pelo site da Microsoft, e abra o Vieta de novo.`;
  }
  if (userAgent.includes('Linux')) {
    return `O WebKitGTK deste computador é antigo e não tem ${missing}. Instale as atualizações do sistema (no pacote snap, “sudo snap refresh”) e abra o Vieta de novo.`;
  }
  return `O WebKit deste sistema é antigo e não tem ${missing}. Atualize o macOS e abra o Vieta de novo.`;
}

/** Aviso fixo no topo da página quando o motor não roda aqui. */
export function showUnsupported(message: string): void {
  const bar = document.createElement('div');
  bar.id = 'compat-warning';
  bar.setAttribute('role', 'alert');
  bar.textContent = message;
  document.body.prepend(bar);
}
