# Versão web do Vieta

Os mesmos arquivos do app, como site estático: o cálculo roda no navegador de cada pessoa (Giac em
WASM num Web Worker), sem servidor de cálculo. Dá para pôr em qualquer pasta de um site.

## Publicar

```bash
VITE_SOURCE_URL=https://endereco-do-codigo-fonte npm run build:web
```

No PowerShell: `$env:VITE_SOURCE_URL='https://…'; npm run build:web`.

Gera `dist-web/` (caminhos relativos). Copiar a pasta inteira para o site, por exemplo para
`/vieta/`, e abrir `…/vieta/index.html`. `VITE_SOURCE_URL` põe no rodapé o link "Código-fonte e
licença (GPL-3.0)": o Giac é GPL e quem recebe o programa pelo navegador precisa do caminho para
o código (inclusive os patches de `scripts/giac-wasm/`). Sem a variável, o link não aparece.

## O que o servidor precisa

- **`.wasm` com `Content-Type: application/wasm`** (senão o navegador compila sem streaming, mais
  devagar).
- **Compressão (brotli ou gzip) para `.wasm`, `.js`, `.css`**: o `giac.wasm` tem 9,9 MB; comprimido,
  2,8 MB (brotli) ou 3,3 MB (gzip). Sem compressão, o primeiro carregamento baixa os 9,9 MB.
- Cache longo para `assets/` (nomes com hash) e para `giac/` (a URL leva `?v=<hash do .wasm>`).
  `index.html` sem cache longo.
- `manifest.webmanifest` com `Content-Type: application/manifest+json` (os navegadores costumam
  aceitar outro tipo, mas é o correto).
- Nada de cabeçalhos especiais (o motor não usa SharedArrayBuffer).

## Ícones

Favicon (`.svg` e `.ico`), `apple-touch-icon.png` e o manifest com ícones de 192 e 512 px (um deles
"maskable") ficam em `public/`. As imagens saem do ícone do app por `node scripts/web-icons.mjs`;
só rodar de novo se `src-tauri/icons/icon.svg` mudar. Os caminhos são relativos, como o resto do
site.

## Navegadores

O motor usa exceções WebAssembly com `exnref` (Chrome/Edge a partir da 137; Firefox e Safari
recentes, versões exatas por confirmar em máquina real). A página confere isso na abertura
(`webcheck.ts`) e mostra um aviso se faltar.

## Diferenças em relação ao app

- **Salvar**: no Chrome e no Edge grava no próprio arquivo (File System Access API); nos outros
  vira download: o programa pergunta o nome do arquivo (`askFileName`), mas a pasta é a de
  downloads do navegador, que não deixa escolher (no Safari, "Ajustes → Geral → Local de download
  de arquivos" ou "Perguntar para cada download"). Salvar de novo baixa outra cópia. **Abrir**: seletor de arquivos ou arrastar
  e soltar (`.vws`, `.cws`, `.mws`, `.mw`).
- **Rascunho automático** (`webdraft.ts`, IndexedDB): as abas com alterações não salvas voltam na
  próxima visita, como "nome (rascunho)". Por isso o navegador não pergunta ao fechar a página (só
  se o IndexedDB não funcionar).
- **Atalhos**: o navegador toma ⌘N, ⌘T, ⌘W, ⌘[ ⌘] e ⌃Tab; valem `⌥⇧N` nova aba, `⌥⇧W` fechar,
  `⌥⇧T` texto, `⌥⇧[` e `⌥⇧]` desrecuar/recuar, `⌥⇧I` interromper, `⌥⇧R` reiniciar o kernel,
  `⌥⇧←`/`⌥⇧→` trocar de aba (Alt+Shift no Windows e Linux). Os botões da barra mostram os atalhos
  certos. Os demais (⌘S, ⌘O, ⌘J, ⇧⌘↩…) são os mesmos.
- Arquivos que a worksheet grava (`ExportMatrix`, `writedata`) e a imagem do gráfico viram
  downloads.
- `readdata` não lê arquivos: o navegador não dá acesso ao disco, e a instrução responde com erro.
- Sem menu nativo; sem arquivos recentes nem abrir pelo Finder.

## Ainda não feito

Modo offline (service worker/PWA), link para compartilhar uma worksheet, teste em Safari e Firefox
reais e em celular (a memória do Giac cresce até 2 GB: abas de celular podem cair).
