/// <reference types="vite/client" />

/** Hash do giac.wasm (vite.config.ts), para a URL do motor mudar quando ele muda. */
declare const __GIAC_VERSION__: string;

interface ImportMetaEnv {
  /** Endereço do código-fonte, mostrado no rodapé da versão web (obrigação da GPL). */
  readonly VITE_SOURCE_URL?: string;
}
