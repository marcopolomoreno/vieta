// Símbolos que o giacjs oficial tira de opengl.cc (render WebGL do Xcas), que não usamos:
// o Vieta desenha os gráficos no front. Sem eles o módulo aborta no init (gettext).
#include <signal.h>

const char * gettext(const char * s) { return s; }

namespace giac {
  class gen;
  struct context;
  // plot3d: nunca chamado com 'last' 3D porque o worker não tem UI; devolve id 0.
  int giac_gen_renderer(const gen &, const context *) { return 0; }
}

extern "C" int sigsuspend(const sigset_t *) { return -1; }
