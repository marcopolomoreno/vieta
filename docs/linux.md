# Vieta no Linux

Três formas de distribuir: snap (Snap Store), `.deb` e AppImage (estes dois, em release do GitHub).
O Flathub fica para depois: a política dele não aceita manifesto com conteúdo gerado por IA, então não há
manifesto aqui.

Ambiente usado: Linux Mint 21.3 (base Ubuntu 22.04) numa máquina virtual, 2026-12-14.

## Preparar a máquina

```bash
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev librsvg2-dev
```

Também: `git`, `m4`, `make`, Python 3.10+, Node 22 (nvm) e Rust (rustup). Depois, na pasta do
projeto:

```bash
npm install
npm run setup:giac   # compila o motor em public/giac (na 1ª vez baixa ~2 GB e demora)
npm test
npx tauri dev
```

Para o snap, `snapd`, `snapcraft` e `lxd`. O Mint bloqueia o `snapd` por padrão:

```bash
sudo rm /etc/apt/preferences.d/nosnap.pref
sudo apt update && sudo apt install snapd
sudo snap install snapcraft --classic
sudo snap install lxd
sudo /snap/bin/lxd init --auto
sudo usermod -aG lxd $USER
```

No fim, reiniciar (ou, sem reiniciar, construir com `sg lxd -c scripts/snap.sh`).

## Construir o snap

```bash
scripts/snap.sh
```

Sai `vieta_<versão>_amd64.snap` na raiz do projeto. A configuração está em `snap/`.

- O script constrói a partir de uma cópia limpa em `~/.cache/vieta-snap`: o `source: .` do
  `snapcraft` levaria junto `node_modules` e `src-tauri/target` (vários GB).
- O motor não é compilado dentro do contêiner: o script leva o `public/giac` já pronto. Sem ele, a
  construção para com um aviso (e o `snapcraft` remoto não serve).
- O WebKit não vai dentro do pacote: vem da extensão `gnome` (snap `gnome-42-2204`), que o
  atualiza. O motor precisa de um WebKitGTK com exceções `exnref` de WebAssembly (o 2.50 tem).

## Instalar e testar

```bash
sudo snap install ./vieta_1.0.0_amd64.snap --dangerous
```

Pen drive (opcional): o plug `removable-media` não conecta sozinho.

```bash
sudo snap connect vieta:removable-media
```

A testar no snap instalado:

- salvar na pasta pessoal, com e sem a extensão digitada, e reabrir;
- abrir um `.mws` e um `.mw`;
- fechar e abrir de novo: as abas voltam;
- numa aba ainda não salva, `writedata("teste.txt", [[1,2]]);` grava na pasta pessoal (e não em
  `~/snap/vieta/`);
- salvar o PNG de um gráfico e copiar a imagem.

O diálogo de arquivos do snap passa pelo portal do sistema. A gravação cria um `.tmp-vieta` ao lado
do arquivo e o renomeia.

### Duplo clique num `.vws`

Um snap não registra tipos de arquivo no sistema. Sem isso o sistema vê o `.vws` como `text/plain`
(confirmado com `xdg-mime query filetype`) e o abre no editor de texto; abrir pelo próprio app
funciona. Para quem quiser o duplo clique, o registro é por usuário, sem `sudo`, e fica fora do snap:

```bash
mkdir -p ~/.local/share/mime/packages
cp src-tauri/linux/mime.xml ~/.local/share/mime/packages/vieta.xml
update-mime-database ~/.local/share/mime
xdg-mime default vieta_vieta.desktop application/x-vieta-worksheet
```

O `.deb` resolve isso sozinho (leva o XML e o atalho com `%F`); o AppImage leva o XML, mas não o
registra sozinho.

## Gerar o .deb e o AppImage

```bash
npx tauri build
```

Saem em `src-tauri/target/release/bundle/deb/` e `.../appimage/` (uns 7 minutos). Na primeira vez
o Tauri baixa do GitHub as ferramentas do AppImage (`linuxdeploy` e outras).

O que é só do Linux está em `src-tauri/tauri.linux.conf.json` (o Tauri o junta ao
`tauri.conf.json` só no Linux), em `src-tauri/linux/mime.xml` (ensina ao sistema que `*.vws` e
`*.cws` são worksheets do Vieta) e em `src-tauri/linux/vieta.desktop` (atalho com `%F`, para o duplo
clique entregar o arquivo ao app; o AppImage não aceita modelo próprio e reaproveita o do `.deb`).

- O `.deb` (5,8 MB) usa o WebKitGTK do sistema (depende de `libwebkit2gtk-4.1-0`); instala com
  `sudo apt install ./Vieta_1.0.0_amd64.deb`. É o que faz o duplo clique em `.vws` funcionar.
- O AppImage (87 MB) leva as bibliotecas junto. Precisa de `chmod +x` e do `libfuse2`
  (`sudo apt install libfuse2`). Não registra o tipo de arquivo, mas aceita o arquivo na linha de
  comando (`./Vieta_1.0.0_amd64.AppImage arquivo.vws`).
- Gerados no Ubuntu 22.04 / Mint 21, pedem esse sistema ou um mais novo (glibc 2.35). Só `amd64`.
  Nenhum dos dois se atualiza sozinho.

### Para distribuir fora da loja (GitHub)

Copiar os pacotes para `dist-linux/` (fora do git), com a soma de verificação, e anexá-los a uma
release no GitHub (junto com o `giac_stable.tgz`, pela GPL):

```bash
mkdir -p dist-linux && cp src-tauri/target/release/bundle/deb/*.deb src-tauri/target/release/bundle/appimage/*.AppImage dist-linux/
(cd dist-linux && sha256sum *.deb *.AppImage > SHA256SUMS)
```

## Diferenças no Linux

| Assunto | Como é |
|---|---|
| Menus e atalhos | A barra de menus da página, como no Windows, com Ctrl |
| Fonte da interface | Ubuntu, se houver; senão a sem serifa do sistema |
| Fontes da worksheet | Courier New e Times New Roman caem nas Liberation, de mesmas medidas |
| Diálogo de abrir | O GTK diferencia maiúsculas; os filtros levam as duas formas (`mws` e `MWS`) |
| Nome sem extensão ao salvar | O GTK só confirma a sobrescrita do nome digitado: o app completa a extensão e pergunta de novo se o arquivo existe |
| Pasta pessoal no snap | O `HOME` é uma pasta própria do snap; os arquivos pedidos pela worksheet usam `SNAP_REAL_HOME` |
| Tecla morta `^` | No ABNT2 o compose do X11 transforma `^` e `2` em `²`: a entrada de código troca sobrescritos (`²`, `ⁿ`, `⁻¹`…) por `^2`, `^n`, `^(-1)`, também ao colar. O `²` chega como uma composição do WebKit (`insertFromComposition` e `compositionend`): a troca é feita no fim dela, nunca no meio. Fora de aspas e comentários. `^` seguido de a, e, i, o, u vira `â`, `ê`…: digitar `^`, espaço e a letra |
| Segunda execução | Abre outra janela (no Windows, o arquivo vira uma aba da janela aberta) |

O `.deb` gerado por `npx tauri build --bundles deb` serve de miolo para o snap (o snap ignora o
atalho e o XML que vêm nele e usa o seu, em `snap/gui/`).

## Testes feitos (2026-12-14)

`npm test` (1020 testes) e `cargo test`. No app de produção do `.deb`, fora do snap, dentro de um
Xephyr (servidor X numa janela), com `HOME` e D-Bus isolados:

- contas, gráfico 2D (com ampliação), gráfico 3D (com giro), menus, Sobre;
- salvar `.vws`; salvar PNG duas vezes sem digitar a extensão (pergunta antes de substituir);
- copiar a imagem de um gráfico;
- abrir um `.MWS` com o nome em maiúsculas e executá-lo; abrir um `.vws` passado na linha de
  comando, com espaços e acentos;
- sair com alterações não salvas;
- teclado ABNT2 (`setxkbmap -layout br -model abnt2`), com a tecla morta: `a^2` no fim da linha, `x^(3*x-1)`, `y^n` e `^`+espaço saem como digitados.

Na máquina virtual não há aceleração 3D, e a renderização é por software.

O snap foi construído sem avisos dos verificadores (5,5 MB; a primeira construção leva uns 25
minutos, quase tudo para baixar o SDK do GNOME e compilar). O SDK usa o mesmo WebKitGTK 2.50.4
desta máquina. O snap instalado foi testado pelo dono do projeto (abrir, salvar, tecla `^`) e
publicado na Snap Store em 2026-12-15.

O AppImage foi testado em 2026-12-15 num Xephyr, com `HOME` e D-Bus isolados: abriu um `.vws`
passado na linha de comando (nome com espaço e acento) e calculou `diff(x^2*sin(x),x)`, ou seja, o
motor WASM roda dentro dele. O conteúdo do `.deb` foi conferido (`dpkg-deb -c`, atalho validado
com `desktop-file-validate`); a instalação dele, com duplo clique, fica para quem tem `sudo`.

## Publicar

O login (`snapcraft login`) é do dono da conta. Registrar o nome e enviar só com o aval dele.

```bash
snapcraft register vieta
snapcraft upload --release=stable ./vieta_1.0.0_amd64.snap
```

- `snap info vieta` não achava snap publicado com o nome em 2026-12-14. Isso não garante que o
  nome esteja livre: só o `register` confirma.
- O ícone embutido no snap não apareceu na Store logo após o envio: foi preciso enviá-lo na ficha.
- Ficha (ícone e capturas) em <https://snapcraft.io/vieta/listing>. As capturas estão em
  [loja/pt-br/](loja/pt-br/); o ícone é `snap/gui/vieta.png`.
- Pela GPL, quem recebe o programa tem de achar o código correspondente: anexar a uma release do
  repositório o `giac_stable.tgz` usado (ver `THIRD-PARTY-NOTICES.md`), como no roteiro da
  Microsoft Store.
