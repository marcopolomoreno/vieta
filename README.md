# Vieta

Worksheet de álgebra simbólica para macOS (Apple Silicon), Windows e Linux (ver [docs/linux.md](docs/linux.md)) no estilo das worksheets clássicas:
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

## Licença

© 2026 Marco Polo Moreno de Souza. Software livre, sem garantia, sob a
**GPL-3.0-or-later**: ver [LICENSE](LICENSE). O Giac é GPL, e o app inteiro segue a mesma licença.
Os componentes de terceiros e as licenças deles estão em
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

Decisões e convenções em [CLAUDE.md](CLAUDE.md), roteiro em [docs/ROADMAP.md](docs/ROADMAP.md).
