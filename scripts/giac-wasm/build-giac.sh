#!/usr/bin/env bash
# Compila o Giac stable (2.1.0) para WASM com exceções C++ capturáveis e memória que cresce.
# Depende de build-deps.sh (GMP/MPFR em $WORK/prefix). Chamado por scripts/setup-giac.sh.
# Uso: WORK=<pasta de trabalho> ./scripts/giac-wasm/build-giac.sh <saída>
#
# Exceções (EH): o padrão é o formato exnref das exceções WASM. No WebKit as exceções "legadas"
# (-fwasm-exceptions sozinho) dobram a memória da página e as emuladas em JS (-fexceptions)
# deixam o .wasm 40% maior e o expand 2,5x mais lento; sem exceções, qualquer erro interno do
# Giac derruba o kernel. Medições em docs/spike-giac-wasm.md, seção 6.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK=${WORK:?defina WORK}
OUT=${1:?pasta de saída}
PREFIX=$WORK/prefix
JOBS=${JOBS:-$(sysctl -n hw.ncpu)}
EH=${EH:--fwasm-exceptions -sWASM_LEGACY_EXCEPTIONS=0}
# -Oz: .wasm de 9,9 MB (-O2: 20,2 MB), carga mais rápida, ~30 MB a menos no WebContent e a mesma
# velocidade nos comandos medidos (docs/spike-giac-wasm.md, seção 7)
OPT=${OPT:--Oz}
GIAC_SHA=cdec29897d6a55f9e53f82285ffd85cd82bcaba0bd90a494f710be002bd73f57
source "$WORK/emsdk/emsdk_env.sh" >/dev/null 2>&1

cd "$WORK/src-dl"
echo "$GIAC_SHA  giac_stable.tgz" | shasum -a 256 -c - || {
  echo "giac_stable.tgz mudou: o autor publicou um stable novo. Conferir e atualizar GIAC_SHA." >&2
  exit 1
}

SRC=$WORK/build/giac
PATCHES=5 # subir quando mudar algum patch abaixo
STAMP="$OPT $EH $GIAC_SHA patches=$PATCHES"
# o libgiac.a só vale para as mesmas opções de compilação
if [ ! -f "$SRC/src/.libs/libgiac.a" ] || [ "$(cat "$SRC/.calc-flags" 2>/dev/null)" != "$STAMP" ]; then
  rm -rf "$SRC" && mkdir -p "$SRC"
  tar xzf giac_stable.tgz -C "$SRC" --strip-components 1
  cd "$SRC"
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
  # O caseval avalia um nível só (iprotecteval(g,1,...)): a:=b+1; b:=5; a dava b+1. O nível de
  # cima do Maple avalia por completo; eval_level é o nível do contexto (25 por padrão).
  sed -i '' 's/iprotecteval(g,1,&C)/iprotecteval(g,eval_level(\&C),\&C)/g' gen.cc
  grep -q 'iprotecteval(g,eval_level(&C),&C)' gen.cc || { echo "patch do caseval não aplicou" >&2; exit 1; }
  # Recursão além de MAX_RECURSION_LEVEL: o Giac trocava para o nr_eval, que devolvia lixo
  # (matrix[matrix[...]]) e, numa recursão infinita, rodava para sempre. Vira erro, como no Maple.
  perl -0pi -e 's/>= MAX_RECURSION_LEVEL\+10\)\{/>= MAX_RECURSION_LEVEL){ \/\/ calc: sem nr_eval/' gen.cc
  sed -i '' -e 's/"Too many recursions)"/"too many levels of recursion"/' gen.cc
  sed -i '' -e 's/"Too many recursions"/"too many levels of recursion"/g' prog.cc
  grep -q 'calc: sem nr_eval' gen.cc || { echo "patch da recursão não aplicou" >&2; exit 1; }
  # ilaplace (e o desolve de sistemas, que o usa): a hipótese "inteiro" ia para um nome local, e a
  # tabela de variáveis guarda o ponteiro do nome: ficava apontando para memória liberada, e depois
  # variáveis sumiam. Os nomes passam a durar, e a hipótese só é feita quando há o que somar.
  perl -0pi -e 's/gen F,h,n=identificateur\(" n"\),k=identificateur\(" k"\);/gen F,h; static gen n=identificateur(" n"),k=identificateur(" k"); \/\/ calc: nomes que duram/' signalprocessing.cc
  perl -0pi -e 's/(\n *sto\(gen\(makevecteur\(change_subtype\(2,1\)\),_ASSUME__VECT\),n,contextptr\);)(\n *orig=0;\n *expand_lt\(g,s,f,a,contextptr\);\n *if \(a\.empty\(\)\)\n *return false;)/$2$1/' signalprocessing.cc
  grep -A1 'return false;' signalprocessing.cc | grep -q 'change_subtype(2,1)),_ASSUME__VECT),n,' &&
    grep -q 'calc: nomes que duram' signalprocessing.cc || { echo "patch do ilaplace não aplicou" >&2; exit 1; }
  # Um nome x ou t sem valor, aplicado a um argumento, era a identidade (x(0) dava 0 e x(t+h)
  # dava t+h, sem aviso). No modo Maple é uma função desconhecida, como com qualquer outro nome.
  perl -0pi -e 's/if \(\*this==x__IDNT_e \|\| \*this==t__IDNT_e\)\{/if (xcas_mode(contextptr)!=1 && (*this==x__IDNT_e || *this==t__IDNT_e)){ \/\/ calc: x(a) fica x(a)/' gen.cc
  grep -q 'calc: x(a) fica x(a)' gen.cc || { echo "patch do x(a) não aplicou" >&2; exit 1; }
  # Uma lista com uma sequência dentro, passada direto a uma chamada (f([seq(i, i=1..3)]),
  # f([op(L)])), chegava com um elemento só, e o procedimento calculava errado sem aviso. Os
  # argumentos têm uma avaliação própria (eval_except_equal), que não desfazia a sequência. No
  # modo Maple passa a desfazer dentro de listas e conjuntos, e o conjunto com repetidos os
  # perde (só nesse caso ele é reordenado). Entre os argumentos soltos nada muda: auxiliares da
  # camada de compatibilidade recebem uma sequência num argumento só (calc_set).
  perl -0pi -e 's/(v\[i\]=eval_except_equal\(v\[i\],contextptr\);\n)(\s*return gen\(v,b\.subtype\);)/$1      if (xcas_mode(contextptr)==1 && b.subtype!=_SEQ__VECT){ \/\/ calc: sequências se desfazem nas listas\n\tvecteur w;\n\tfor (int i=0;i<int(v.size());++i){\n\t  if (v[i].type!=_VECT || v[i].subtype!=_SEQ__VECT){\n\t    w.push_back(v[i]);\n\t    continue;\n\t  }\n\t  for (int j=0;j<int(v[i]._VECTptr->size());++j)\n\t    w.push_back((*v[i]._VECTptr)[j]);\n\t}\n\tif (b.subtype==_SET__VECT){\n\t  vecteur u=w;\n\t  chk_set(u);\n\t  if (u.size()!=w.size())\n\t    return gen(u,b.subtype);\n\t}\n\treturn gen(w,b.subtype);\n      }\n$2/' usual.cc
  grep -q 'calc: sequências se desfazem nas listas' usual.cc || { echo "patch das sequências não aplicou" >&2; exit 1; }
  # mkjs vem no tarball como binário Linux; gera js.c/js.h com um mkjs nativo
  /usr/bin/c++ mkjs.cc -o mkjs && ./mkjs
  # o tar mexe nas datas; não deixar o make tentar regenerar o configure
  emmake make -j"$JOBS" AUTOCONF=: AUTOMAKE=: ACLOCAL=: AUTOHEADER=: libgiac.la >../../giac-make.log 2>&1
  echo "$STAMP" >"$SRC/.calc-flags"
fi

mkdir -p "$OUT"
cd "$SRC/src"
# shellcheck disable=SC2086  # $OPT e $EH são listas de opções
em++ $OPT $EH -c "$HERE/stubs.cc" -o "$WORK/build/stubs.o"
# Mesma interface do giacjs 1.9: script clássico com Module global, cwrap('caseval'), HEAP8.
# shellcheck disable=SC2086
em++ $OPT $EH "$WORK/build/stubs.o" .libs/libgiac.a "$PREFIX/lib/libmpfr.a" "$PREFIX/lib/libgmp.a" \
  -o "$OUT/giac.js" \
  -sEXPORTED_FUNCTIONS=_caseval -sEXPORTED_RUNTIME_METHODS=cwrap,HEAP8 \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=32MB -sMAXIMUM_MEMORY=2GB -sSTACK_SIZE=5MB \
  -sENVIRONMENT=web,worker,node -sFILESYSTEM=1 -sERROR_ON_UNDEFINED_SYMBOLS=0 \
  2>"$WORK/build/giac-link.log"
# licenças: Giac GPL-3.0-or-later; GMP e MPFR LGPL-3.0-or-later (ligadas estaticamente)
{
  cat "$SRC/COPYING"
  printf '\n\n==== GMP 6.3.0 (LGPL-3.0-or-later / GPL-2.0-or-later) ====\n\n'
  cat "$WORK/build/gmp-6.3.0/COPYING.LESSERv3"
  printf '\n\n==== MPFR 4.2.2 (LGPL-3.0-or-later) ====\n\n'
  cat "$WORK/build/mpfr-4.2.2/COPYING.LESSER"
} >"$OUT/LICENSE"
ls -l "$OUT"
