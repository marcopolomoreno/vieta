import { describe, expect, it } from 'vitest';
import { accelLabel, isContextClick, onlyMod } from '../../src/keys';

const press = (keys: { meta?: boolean; ctrl?: boolean; alt?: boolean }) => ({ metaKey: !!keys.meta, ctrlKey: !!keys.ctrl, altKey: !!keys.alt });

describe('modificador dos comandos', () => {
  it('é ⌘ no Mac e Ctrl nos outros', () => {
    expect(onlyMod(press({ meta: true }), true)).toBe(true);
    expect(onlyMod(press({ ctrl: true }), true)).toBe(false);
    expect(onlyMod(press({ ctrl: true }), false)).toBe(true);
    expect(onlyMod(press({ meta: true }), false)).toBe(false);
  });

  it('não vale acompanhado: Ctrl+Alt é o AltGr, que digita caracteres', () => {
    expect(onlyMod(press({ ctrl: true, alt: true }), false)).toBe(false);
    expect(onlyMod(press({ meta: true, ctrl: true }), true)).toBe(false);
  });

  it('Ctrl+clique é menu de contexto só no Mac', () => {
    expect(isContextClick({ ctrlKey: true }, true)).toBe(true);
    expect(isContextClick({ ctrlKey: true }, false)).toBe(false);
  });
});

describe('atalhos por extenso', () => {
  it('no Mac usa os símbolos, na ordem do sistema', () => {
    expect(accelLabel('CmdOrCtrl+Shift+S', true)).toBe('⇧⌘S');
    expect(accelLabel('CmdOrCtrl+Shift+Enter', true)).toBe('⇧⌘↩');
    expect(accelLabel('CmdOrCtrl+-', true)).toBe('⌘−');
    expect(accelLabel('Alt+Shift+KeyN', true)).toBe('⌥⇧N');
  });

  it('no Windows escreve os nomes', () => {
    expect(accelLabel('CmdOrCtrl+Shift+S', false)).toBe('Ctrl+Shift+S');
    expect(accelLabel('CmdOrCtrl+]', false)).toBe('Ctrl+]');
    expect(accelLabel('CmdOrCtrl+Shift+Enter', false)).toBe('Ctrl+Shift+Enter');
    expect(accelLabel('Alt+Shift+BracketLeft', false)).toBe('Alt+Shift+[');
  });
});
