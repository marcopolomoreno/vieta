/**
 * Teclado por plataforma: o modificador dos comandos é ⌘ no macOS e Ctrl nos outros sistemas.
 * Sem DOM (testado em tests/unit/keys.test.ts).
 */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
/** Linux (WebKitGTK): o diálogo de arquivos e a pasta pessoal do snap pedem cuidado próprio. */
export const isLinux = typeof navigator !== 'undefined' && /Linux/.test(navigator.platform);

interface Modifiers {
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

/**
 * O modificador de comandos está apertado, sem os outros? O Shift fica por conta de quem chama.
 * Ctrl+Alt fica de fora: é o AltGr, que no teclado ABNT2 digita caracteres.
 */
export const onlyMod = (e: Modifiers, mac = isMac): boolean =>
  !e.altKey && (mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

/** Ctrl+clique abre o menu de contexto só no macOS. */
export const isContextClick = (e: { ctrlKey: boolean }, mac = isMac): boolean => mac && e.ctrlKey;

const MAC_SYMBOLS: Record<string, string> = { CmdOrCtrl: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Enter: '↩', Backspace: '⌫' };
const OTHER_NAMES: Record<string, string> = { CmdOrCtrl: 'Ctrl' };
const KEY_NAMES: Record<string, string> = { ArrowRight: '→', ArrowLeft: '←', BracketRight: ']', BracketLeft: '[', '-': '−' };
/** A ordem em que o macOS escreve os modificadores. */
const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'CmdOrCtrl'];

/** "CmdOrCtrl+Shift+S" (ou "Alt+Shift+KeyN") como se escreve aqui: ⇧⌘S no Mac, Ctrl+Shift+S nos outros. */
export function accelLabel(accel: string, mac = isMac): string {
  const parts = accel.split('+');
  const key = parts.pop()!.replace(/^Key/, '');
  if (mac) parts.sort((a, b) => MAC_ORDER.indexOf(a) - MAC_ORDER.indexOf(b));
  const names = [...parts, key].map((p) => (mac ? MAC_SYMBOLS[p] : OTHER_NAMES[p]) ?? KEY_NAMES[p] ?? p);
  return names.join(mac ? '' : '+');
}

interface KeyPress extends Modifiers {
  key: string;
  shiftKey: boolean;
}

/**
 * A tecla é o atalho ("CmdOrCtrl+Shift+S")? Só para o Windows e o Linux, onde a barra de menus é da
 * página, e os atalhos também. O `+` também serve de `=`.
 */
export function matchesAccel(e: KeyPress, accel: string): boolean {
  const parts = accel.split('+');
  const key = parts.pop()!.toLowerCase();
  if (!parts.includes('CmdOrCtrl') || !onlyMod(e, false)) return false;
  const pressed = e.key.toLowerCase();
  if (key === '=' && pressed === '+') return true;
  return pressed === key && e.shiftKey === parts.includes('Shift');
}

/**
 * Teclas do navegador que não podem valer no app: recarregar a página (perde o que não foi salvo),
 * imprimir, buscar e o cursor de navegação.
 */
export function isBrowserKey(e: KeyPress): boolean {
  if (e.key === 'F3' || e.key === 'F5' || e.key === 'F7') return true;
  return onlyMod(e, false) && ['r', 'p', 'f', 'g', 'u'].includes(e.key.toLowerCase());
}
