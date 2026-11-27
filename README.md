# Vieta

Worksheet de álgebra simbólica para macOS (Apple Silicon) no estilo das worksheets clássicas:
prompt `>`, entrada em vermelho, saída 2D centralizada, seções recolhíveis. Funciona offline.
O motor é o [Giac](https://www-fourier.univ-grenoble-alpes.fr/~parisse/giac.html)
(B. Parisse e R. De Graeve) em modo de compatibilidade Maple, compilado para WebAssembly.

```bash
./scripts/setup-giac.sh            # baixa o Giac (confere SHA-256)
npm install
npx tauri dev                      # desenvolvimento
npx tauri build --bundles app      # gera src-tauri/target/release/bundle/macos/Vieta.app
npm test                           # testes (parser, impressor 2D, motor com o Giac real)
```

O app não é assinado: na primeira vez, abra com Ctrl+clique → Abrir.

Licença: GPL-3.0-or-later (o Giac é GPL-3.0). Decisões e convenções em [CLAUDE.md](CLAUDE.md),
roteiro em [docs/ROADMAP.md](docs/ROADMAP.md).
