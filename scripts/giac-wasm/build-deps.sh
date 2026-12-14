#!/usr/bin/env bash
# Compila GMP e MPFR para WASM (Emscripten), estáticos, num prefixo próprio (~2 min).
# Chamado por scripts/setup-giac.sh. Uso: WORK=<pasta de trabalho> ./scripts/giac-wasm/build-deps.sh
# Espera em $WORK/src-dl: gmp-6.3.0.tar.xz, mpfr-4.2.2.tar.xz; emsdk em $WORK/emsdk.
set -euo pipefail
WORK=${WORK:?defina WORK}
PREFIX=$WORK/prefix
JOBS=${JOBS:-$(nproc 2>/dev/null || sysctl -n hw.ncpu)}
# compilador do próprio computador (no MSYS2 não há /usr/bin/cc)
HOSTCC=${HOSTCC:-$(command -v cc || command -v gcc)}
source "$WORK/emsdk/emsdk_env.sh" >/dev/null 2>&1
# No Windows (MSYS2) o emconfigure é um .exe e não executa um script: vai pelo bash. E os
# compiladores vão pelo nome: o caminho com \ que ele passaria é comido pelo shell do configure
CONFIGURE=(./configure)
case "$(uname -s)" in
  MINGW* | MSYS*)
    CONFIGURE=("$(cygpath -m "$BASH")" ./configure CC=emcc CXX=em++ LD=emcc AR=emar RANLIB=emranlib NM=emnm)
    ;;
esac
mkdir -p "$WORK/build" "$PREFIX"

echo "conferindo hashes"
cd "$WORK/src-dl"
shasum -a 256 -c - <<'EOF'
a3c2b80201b89e68616f4ad30bc66aee4927c3ce50e33929ca819d5c43538898  gmp-6.3.0.tar.xz
b67ba0383ef7e8a8563734e2e889ef5ec3c3b898a01d00fa0a6869ad81c6ce01  mpfr-4.2.2.tar.xz
EOF

# GMP: sem assembly, ABI genérica de 32 bits (wasm32); CC_FOR_BUILD roda os geradores no host.
cd "$WORK/build"
rm -rf gmp-6.3.0 && tar xf "$WORK/src-dl/gmp-6.3.0.tar.xz"
cd gmp-6.3.0
CC_FOR_BUILD=$HOSTCC emconfigure "${CONFIGURE[@]}" --host=none --build="$(./config.guess)" \
  --disable-assembly --disable-shared --enable-static --disable-cxx \
  --prefix="$PREFIX" CFLAGS="-O2" >../gmp-configure.log
emmake make -j"$JOBS" >../gmp-make.log 2>&1
emmake make install >>../gmp-make.log 2>&1

cd "$WORK/build"
rm -rf mpfr-4.2.2 && tar xf "$WORK/src-dl/mpfr-4.2.2.tar.xz"
cd mpfr-4.2.2
emconfigure "${CONFIGURE[@]}" --host=none --build="$(./config.guess)" --disable-shared --enable-static \
  --with-gmp="$PREFIX" --prefix="$PREFIX" CFLAGS="-O2" >../mpfr-configure.log
emmake make -j"$JOBS" >../mpfr-make.log 2>&1
emmake make install >>../mpfr-make.log 2>&1

ls -l "$PREFIX/lib"
