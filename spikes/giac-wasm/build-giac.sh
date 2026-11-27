#!/usr/bin/env bash
# Spike: compila o Giac stable (2.1.0) para WASM com exceções C++ nativas do WASM
# (-fwasm-exceptions) e memória que cresce. Depende de build-deps.sh (GMP/MPFR em $WORK/prefix).
# Uso: WORK=~/spike-giac ./spikes/giac-wasm/build-giac.sh [saída]   (padrão: $WORK/out)
# Espera em $WORK/src-dl: giac_stable.tgz (site do B. Parisse).
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=${WORK:-$HOME/spike-giac}
OUT=${1:-$WORK/out}
PREFIX=$WORK/prefix
JOBS=${JOBS:-$(sysctl -n hw.ncpu)}
EH=${EH:--fwasm-exceptions}       # ou "-fexceptions" (exceções emuladas em JS, mais lento)
OPT=${OPT:--O2}
source "$WORK/emsdk/emsdk_env.sh" >/dev/null 2>&1

cd "$WORK/src-dl"
echo "cdec29897d6a55f9e53f82285ffd85cd82bcaba0bd90a494f710be002bd73f57  giac_stable.tgz" | shasum -a 256 -c -

if [ ! -f "$WORK/build/giac/src/.libs/libgiac.a" ]; then
  rm -rf "$WORK/build/giac" && mkdir -p "$WORK/build/giac"
  tar xzf giac_stable.tgz -C "$WORK/build/giac" --strip-components 1
  cd "$WORK/build/giac"
  make distclean >/dev/null 2>&1 || true
  emconfigure ./configure --host=none --build="$(./config.guess)" --disable-shared --enable-static \
    --disable-gui --disable-fltk --disable-ntl --disable-pari --disable-gsl --disable-lapack \
    --disable-ecm --disable-bernmm --disable-glpk --disable-ao --disable-samplerate --disable-curl \
    --disable-png --disable-gettext --disable-nls --disable-micropy --disable-quickjs --disable-cocoa \
    --disable-gmpxx --disable-dl --without-x \
    CPPFLAGS="-I$PREFIX/include -DEMCC -DGIAC_GENERIC_CONSTANTS" LDFLAGS="-L$PREFIX/lib" \
    CFLAGS="$OPT $EH" CXXFLAGS="$OPT $EH" >../giac-configure.log 2>&1
  # Sem threads: o caseval com pthread perde o histórico (ans()) quando pthread_create falha.
  # src/config.h (que vem no tarball) tem precedência sobre o da raiz: mudar os dois.
  sed -i '' -e 's|^#define HAVE_LIBPTHREAD 1|/* #undef HAVE_LIBPTHREAD */|' \
            -e 's|^#define HAVE_PTHREAD_H 1|/* #undef HAVE_PTHREAD_H */|' config.h src/config.h
  cd src
  # libc++ recente: std::inserter precisa de <iterator>
  grep -q '<iterator>' graphe.cc || sed -i '' '1,/^#include/s/^\(#include .*\)$/#include <iterator>\n\1/' graphe.cc
  # mkjs vem no tarball como binário Linux; gera js.c/js.h com um mkjs nativo
  /usr/bin/c++ mkjs.cc -o mkjs && ./mkjs
  # o tar mexe nas datas; não deixar o make tentar regenerar o configure
  emmake make -j"$JOBS" AUTOCONF=: AUTOMAKE=: ACLOCAL=: AUTOHEADER=: libgiac.la >../../giac-make.log 2>&1
fi

mkdir -p "$OUT"
cd "$WORK/build/giac/src"
em++ $OPT $EH -c "$HERE/stubs.cc" -o "$WORK/build/stubs.o"
# Mesma interface do giacjs 1.9: script clássico com Module global, cwrap('caseval'), HEAP8.
em++ $OPT $EH "$WORK/build/stubs.o" .libs/libgiac.a "$PREFIX/lib/libmpfr.a" "$PREFIX/lib/libgmp.a" \
  -o "$OUT/giac.js" \
  -sEXPORTED_FUNCTIONS=_caseval -sEXPORTED_RUNTIME_METHODS=cwrap,HEAP8 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=32MB -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=5MB \
  -sENVIRONMENT=web,worker,node -sFILESYSTEM=1 -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  -sWASM_BIGINT=1 2>"$WORK/build/giac-link.log"
cp "$WORK/build/giac/COPYING" "$OUT/LICENSE"
ls -l "$OUT"
