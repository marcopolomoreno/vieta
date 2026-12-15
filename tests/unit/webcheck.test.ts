import { beforeAll, describe, expect, it } from 'vitest';
import { supportsWasmExnref, unsupportedMessage } from '../../src/webcheck';
import { loadGiacNode } from '../helpers/giac-node';

// o carregador do Giac liga a opção exnref do V8, que o próprio motor também exige
beforeAll(async () => {
  await loadGiacNode();
});

describe('conferência do navegador', () => {
  it('o módulo mínimo com try_table é válido onde o motor roda', () => {
    expect(supportsWasmExnref()).toBe(true);
  });
});

describe('aviso de motor incompatível', () => {
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Edg/120';
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';

  const linux = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15';

  it('no app do Windows fala do WebView2; no do macOS e no do Linux, do sistema; no site, do navegador', () => {
    expect(unsupportedMessage(true, windows)).toContain('WebView2');
    expect(unsupportedMessage(true, mac)).toContain('macOS');
    expect(unsupportedMessage(true, linux)).toContain('WebKitGTK');
    expect(unsupportedMessage(true, linux)).not.toContain('macOS');
    expect(unsupportedMessage(false, windows)).toContain('Este navegador');
  });
});
