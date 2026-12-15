#!/bin/sh
# Constrói o snap a partir de uma cópia limpa do projeto: sem o que o git ignora (node_modules e
# target pesam vários GB e seriam copiados para dentro do ambiente de construção). Do que o git
# ignora, só vai o motor já compilado (public/giac). O .snap volta para a raiz do projeto.
# Argumentos vão para o snapcraft (ex.: scripts/snap.sh --verbose).
set -eu
cd "$(dirname "$0")/.."
project=$(pwd)
if [ ! -f public/giac/giac.wasm ]; then
  echo "falta o motor em public/giac: rode antes npm run setup:giac" >&2
  exit 1
fi
# a mesma pasta sempre: o snapcraft reaproveita o ambiente de construção dela
stage="${XDG_CACHE_HOME:-$HOME/.cache}/vieta-snap"
mkdir -p "$stage"
find "$stage" -mindepth 1 -delete
git ls-files --cached --others --exclude-standard -z | tar --null -T - -cf - | tar -xf - -C "$stage"
cp -R public/giac "$stage/public/"
cd "$stage"
snapcraft pack "$@"
mv ./*.snap "$project/"
