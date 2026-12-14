/**
 * Teclado por plataforma: o modificador dos comandos é ⌘ no macOS e Ctrl nos outros sistemas.
 * Sem DOM (testado em tests/unit/keys.test.ts).
 */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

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
