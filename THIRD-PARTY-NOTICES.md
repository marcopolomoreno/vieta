# Componentes de terceiros

O Vieta é distribuído sob a **GPL-3.0-or-later** ([LICENSE](LICENSE)). O programa leva dentro os
componentes abaixo, cada um sob a sua própria licença.

## Motor de cálculo (compilado para WebAssembly)

| Componente | Versão | Licença | Autores | Código-fonte |
|---|---|---|---|---|
| Giac | 2.1.0 | GPL-3.0-or-later | Bernard Parisse, Renée De Graeve e colaboradores | [giac_stable.tgz](https://www-fourier.univ-grenoble-alpes.fr/~parisse/giac/giac_stable.tgz) |
| GMP | 6.3.0 | LGPL-3.0-or-later | Free Software Foundation | [gmp-6.3.0.tar.xz](https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz) |
| MPFR | 4.2.2 | LGPL-3.0-or-later | Free Software Foundation | [mpfr-4.2.2.tar.xz](https://www.mpfr.org/mpfr-4.2.2/mpfr-4.2.2.tar.xz) |

**O Giac daqui é modificado.** As alterações e o modo de compilar estão em
[scripts/giac-wasm/](scripts/giac-wasm/) e [scripts/setup-giac.sh](scripts/setup-giac.sh). O
tarball usado é o de SHA-256
`cdec29897d6a55f9e53f82285ffd85cd82bcaba0bd90a494f710be002bd73f57`.

O GMP e o MPFR estão ligados estaticamente. A LGPL dá o direito de trocá-los por versões
modificadas: os scripts acima religam o motor com elas. Texto da LGPL em
[licenses/LGPL-3.0.txt](licenses/LGPL-3.0.txt), que se soma ao da GPL em [LICENSE](LICENSE).

O `.wasm` também leva código de execução do Emscripten e da musl (MIT):
[licenses/runtime-webassembly.txt](licenses/runtime-webassembly.txt).

## Interface e aplicativo

| Componente | Licença | Autores | Código-fonte |
|---|---|---|---|
| KaTeX | MIT | Khan Academy e colaboradores | <https://github.com/KaTeX/KaTeX> |
| Fontes do KaTeX | SIL OFL 1.1 | Design Science, Inc. e Khan Academy | <https://github.com/KaTeX/katex-fonts> |
| three.js | MIT | autores do three.js | <https://github.com/mrdoob/three.js> |
| Tauri e plugins | MIT ou Apache-2.0 | Tauri Programme (Commons Conservancy) | <https://github.com/tauri-apps/tauri> |
| WebView2 Loader (só no Windows) | BSD-3-Clause | Microsoft Corporation | <https://www.nuget.org/packages/Microsoft.Web.WebView2> |

Licença das fontes: [licenses/OFL-1.1-KaTeX.txt](licenses/OFL-1.1-KaTeX.txt).

As licenças do KaTeX, do three.js, do Tauri e de todas as bibliotecas Rust que entram no
executável estão, com os avisos de autoria, em
[licenses/dependencies.txt](licenses/dependencies.txt).

## Código-fonte do Vieta

<https://github.com/marcopolomoreno/vieta>
