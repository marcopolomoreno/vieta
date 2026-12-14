#!/usr/bin/env bash
# Prepara o Giac WASM em public/giac/{giac.js,giac.wasm,LICENSE}. O binário não vai para o git.
#
# Padrão: compila o Giac stable 2.1.0 (decisão D2) com Emscripten 7.0.1, GMP 6.3.0 e MPFR 4.2.2,
# com exceções capturáveis e memória que cresce. Todas as fontes têm SHA-256 conferido. A pasta
# de trabalho (WORK, padrão ~/.cache/calc-giac) guarda emsdk, fontes e builds: a primeira vez leva
# ~5 min e ~2 GB; depois, só o que mudou. Na primeira vez o emsdk pede Python 3.10 ou mais novo (o
# do Xcode não serve): EMSDK_PYTHON=/opt/homebrew/bin/python3 ./scripts/setup-giac.sh
#
# No Windows: `npm run setup:giac` (scripts/setup-giac.mjs chama este aqui pelo MSYS2). Pede o
# MSYS2 com make, m4, diffutils e mingw-w64-ucrt-x86_64-gcc, git e Python do Windows no PATH e o
# Modo de Desenvolvedor ligado (links simbólicos).
#
#   ./scripts/setup-giac.sh            # Giac 2.1.0 compilado aqui
#   ./scripts/setup-giac.sh --giacjs   # giacjs 1.9.0 oficial (o motor anterior), sem compilar
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
mkdir -p public/giac

if [ "${1:-}" = "--giacjs" ]; then
  URL="https://www-fourier.univ-grenoble-alpes.fr/~parisse/giacjs.tar.gz"
  SHA="822d86fb3662d52052a3d9d5d0b038a51ae49d6ec9b90d36a164afbb8266e9f7"
  mkdir -p vendor
  if [ ! -f vendor/giacjs.tar.gz ]; then curl -fL "$URL" -o vendor/giacjs.tar.gz; fi
  echo "$SHA  vendor/giacjs.tar.gz" | shasum -a 256 -c -
  tar xzf vendor/giacjs.tar.gz -C vendor
  node scripts/extract-wasm.mjs vendor/giacjs/giacwasm.js public/giac/giac.js public/giac/giac.wasm giac.wasm
  cp vendor/giacjs/LICENSE public/giac/LICENSE
  exit 0
fi

# No Windows o autotools não aguenta caminhos com espaços (C:\Users\Nome Sobrenome): a pasta de
# trabalho vai para a raiz da unidade do projeto, e o emsdk usa o Python do Windows
case "$(uname -s)" in
  MINGW* | MSYS*)
    case "${WORK:-$HOME}" in *" "*) WORK=$(echo "$ROOT" | cut -d/ -f1,2)/calc-giac ;; esac
    WORK=${WORK:-$HOME/.cache/calc-giac}
    mkdir -p "$WORK/home" "$WORK/tmp"
    export HOME=$WORK/home TMPDIR=$WORK/tmp
    export EMSDK_PYTHON=${EMSDK_PYTHON:-$(command -v python)}
    ;;
esac
export WORK=${WORK:-$HOME/.cache/calc-giac}
EMSDK_VERSION=7.0.1
mkdir -p "$WORK/src-dl" "$WORK/build"

fetch() { # nome url sha
  [ -f "$WORK/src-dl/$1" ] || curl -fL "$2" -o "$WORK/src-dl/$1"
  echo "$3  $WORK/src-dl/$1" | shasum -a 256 -c -
}
fetch giac_stable.tgz https://www-fourier.univ-grenoble-alpes.fr/~parisse/giac/giac_stable.tgz \
  cdec29897d6a55f9e53f82285ffd85cd82bcaba0bd90a494f710be002bd73f57
fetch gmp-6.3.0.tar.xz https://gmplib.org/download/gmp/gmp-6.3.0.tar.xz \
  a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898
fetch mpfr-4.2.2.tar.xz https://www.mpfr.org/mpfr-4.2.2/mpfr-4.2.2.tar.xz \
  b67ba0383ef7e8a8563734e2e889ef5ec3c3b898a01d00fa0a6869ad81c6ce01

if [ ! -d "$WORK/emsdk" ]; then git clone --depth 1 https://github.com/emscripten-core/emsdk.git "$WORK/emsdk"; fi
if ! (source "$WORK/emsdk/emsdk_env.sh" >/dev/null 2>&1 && emcc --version | grep -q " $EMSDK_VERSION "); then
  (cd "$WORK/emsdk" && git pull -q && ./emsdk install "$EMSDK_VERSION" && ./emsdk activate "$EMSDK_VERSION") >"$WORK/emsdk.log" 2>&1
fi

[ -f "$WORK/prefix/lib/libmpfr.a" ] || "$ROOT/scripts/giac-wasm/build-deps.sh"
"$ROOT/scripts/giac-wasm/build-giac.sh" "$ROOT/public/giac"
