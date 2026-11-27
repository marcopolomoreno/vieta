#!/usr/bin/env bash
# Roda cada linha de cases.txt num processo novo contra um build (abort não contamina o próximo),
# com limite de tempo por caso. Uso: ./scripts/giac-wasm/run-cases.sh <dir do build> [segundos]
cd "$(dirname "$0")/../.."
LIMIT=${2:-60}
while IFS= read -r c; do
  [ -z "$c" ] && continue
  t0=$(perl -MTime::HiRes=time -e 'print time')
  out=$(perl -e 'alarm shift; exec @ARGV' "$LIMIT" node --experimental-wasm-exnref --import tsx scripts/giac-wasm/probe.mts "$1" "$c" 2>&1 \
        | sed 's/WARNING: using emscripten GL emulation[^|]*work\.|\{0,1\}//' | cut -c1-260 | tail -4)
  st=$?
  t1=$(perl -MTime::HiRes=time -e 'print time')
  printf '### %s  (%.1f s)\n%s\n\n' "$c" "$(echo "$t1 - $t0" | bc)" "${out:-<sem saída: tempo esgotado ou processo morto>}"
done < scripts/giac-wasm/cases.txt
