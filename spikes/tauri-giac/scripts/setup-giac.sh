#!/usr/bin/env bash
# Baixa o giacjs oficial (GPL-3.0-or-later, B. Parisse et al.), confere o SHA-256
# e gera public/giac/{giac.js,giac.wasm}. O binário não vai para o git.
set -euo pipefail
cd "$(dirname "$0")/.."
URL="https://www-fourier.univ-grenoble-alpes.fr/~parisse/giacjs.tar.gz"
SHA="822d86fb3662d52052a3d9d5d0b038a51ae49d6ec9b90d36a164afbb8266e9f7"
mkdir -p vendor
if [ ! -f vendor/giacjs.tar.gz ]; then curl -fL "$URL" -o vendor/giacjs.tar.gz; fi
echo "$SHA  vendor/giacjs.tar.gz" | shasum -a 256 -c -
tar xzf vendor/giacjs.tar.gz -C vendor
mkdir -p public/giac
node scripts/extract-wasm.mjs vendor/giacjs/giacwasm.js public/giac/giac.js public/giac/giac.wasm giac.wasm
cp vendor/giacjs/LICENSE public/giac/LICENSE
