# Publicar na Microsoft Store

O Vieta vai como pacote **MSIX** (arquivo `.appx`): a loja assina o pacote, sem certificado pago, e
cuida da atualização. O instalador EXE/MSI exigiria certificado de uma autoridade reconhecida e
hospedagem própria. **Nada é enviado sem o autor confirmar.**

Regras conferidas em 2026-12-14 nas páginas da Microsoft ([requisitos do pacote][pac],
[imagens][img], [informações de suporte][sup], [envio][opc], [políticas, 10.1.3 e 10.5.1][pol]).

## O que falta, na ordem

1. **Reservar o nome** no [Partner Center](https://partner.microsoft.com/dashboard) (a mesma conta
   do Fourier): Apps e jogos ▸ Novo produto ▸ Aplicativo MSIX ou PWA ▸ **Vieta**. Em 2026-12-14 "Vieta"
   apareceu como indisponível: reservar outro (o `DisplayName` de
   `src-tauri/msix/AppxManifest.xml` e `scripts/msix.ps1` mudam junto).
2. **Identidade**: em Gerenciamento do produto ▸ Identidade do produto, copiar
   **Package/Identity/Name** para o campo `name` de `src-tauri/msix/identidade.json`.
3. **Versão**: a 1.0.0 já está no projeto. Cada envio novo pede uma maior, igual em
   `src-tauri/tauri.conf.json`, `package.json`, `src-tauri/Cargo.toml` e `APP_VERSION`
   (`src/sheet.ts`); `npm test` confere.
4. **Publicar o código**: juntar `windows-store` à `main`, enviar ao GitHub, deixar o repositório
   público e anexar a uma release o `giac_stable.tgz` usado (ver `THIRD-PARTY-NOTICES.md`). Sem
   isso, a GPL não é atendida e os endereços abaixo não abrem.
5. **Gerar o pacote** e enviar o `.appx` **sem** `_teste`:

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\msix.ps1
   ```

6. Preencher o envio com o que vem abaixo.

## Preencher o envio

- **Preço**: gratuito.
- **Propriedades**: categoria *Educação*. À pergunta sobre informações pessoais, **Não**. A política
  de privacidade é obrigatória assim mesmo (app de área de trabalho, política 10.5.1):
  - Política de privacidade:
    `https://github.com/marcopolomoreno/vieta/blob/main/docs/privacidade.md`
  - Site (é onde está o código-fonte): `https://github.com/marcopolomoreno/vieta`
  - Suporte: `https://github.com/marcopolomoreno/vieta/issues`
- **Classificação etária (IARC)**: responder o questionário. Não há conteúdo sensível, compras,
  anúncios, comunicação entre usuários, localização nem acesso à internet.
- **Requisitos do sistema**: Windows 10 (1809) ou 11, 64 bits, com o Microsoft Edge WebView2
  Runtime atualizado (já vem no Windows 11).
- **Opções de envio**: justificar a capacidade restrita `runFullTrust`:

  > Vieta is a Win32 desktop application (Rust and WebView2, built with Tauri) packaged as MSIX.
  > runFullTrust is required to run its Win32 executable. It is used to open and save the worksheet
  > files the user chooses and to read or write the data files that worksheet commands name. The app
  > does not require elevation, does not install drivers or services and does not access the network.

- **Notas para a certificação**:

  > No account is needed. Type int(x^2, x); at the prompt and press Enter. The interface is in
  > Portuguese.

- **Direitos autorais**: `© 2026 Marco Polo Moreno de Souza`
- **Desenvolvido por**: `Marco Polo Moreno de Souza`
- **Termos de licença adicionais** (preencher sempre; não confirmei o que vale se ficar em branco):

  > O Vieta é software livre, sem garantia, distribuído sob a GNU General Public License, versão 3
  > ou posterior. Você pode usá-lo, estudá-lo, modificá-lo e redistribuí-lo nos termos dessa
  > licença, que prevalecem sobre quaisquer termos padrão da loja. O texto da licença e os avisos
  > dos componentes de terceiros vão com o programa; o código-fonte está em
  > https://github.com/marcopolomoreno/vieta

## Textos da página (português do Brasil)

**Cuidado**: nenhum nome de outro programa no título, nos termos de busca ou nas capturas. Na
descrição, só o aviso de marca do último parágrafo. A descrição não leva endereços da internet.

Descrição curta (até 270 caracteres):

> Álgebra simbólica e gráficos em worksheets: derivadas, integrais, equações, matrizes e gráficos
> 2D e 3D. Sem internet e gratuito.

Descrição:

> O Vieta é uma worksheet de matemática simbólica para estudo, ensino e pesquisa. Você digita um
> comando no prompt, tecla Enter e o resultado aparece em notação matemática, junto com o texto e os
> gráficos da sua worksheet.
>
> Deriva, integra, calcula limites, séries e somas, resolve equações e equações diferenciais (de
> forma exata ou numérica), simplifica e fatora expressões e trabalha com matrizes e vetores, com
> números exatos.
>
> Faz gráficos 2D e 3D, curvas implícitas, campos de direções e animações. O gráfico 2D aceita
> ampliação, e o 3D gira com o mouse.
>
> As worksheets têm seções e texto, abrem em abas independentes e são salvas em arquivos .vws.
> Também abre worksheets .mws e .mw (nem todos os comandos delas são reconhecidos).
>
> A ajuda dos comandos é em português: digite ?diff ou ?plot. O motor de cálculo é o Giac.
> Funciona sem internet e não coleta dados. Software livre (GPL-3.0).
>
> Maple é marca registrada da Waterloo Maple Inc. O Vieta é um programa independente, sem
> afiliação nem endosso.

Recursos do produto (um por linha):

- Resultados em notação matemática
- Derivadas, integrais, limites, séries e somas
- Equações e equações diferenciais, exatas ou numéricas
- Matrizes e vetores com números exatos
- Gráficos 2D, 3D e animações
- Worksheets com texto, seções e abas
- Ajuda dos comandos em português
- Funciona sem internet

Termos de busca (no máximo 7): `álgebra simbólica`, `cálculo`, `integrais`, `derivadas`,
`equações diferenciais`, `gráficos 3D`, `matemática`.

## Imagens

- **Capturas** em [loja/pt-br/](loja/pt-br/) (PNG, 1366 × 768 ou maior; pelo menos 1, melhor 4 ou
  mais), feitas com as worksheets de [loja/exemplos/](loja/exemplos/).
- **Ícone do bloco** 300 × 300 em [loja/logotipos/](loja/logotipos/).

[pac]: https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/app-package-requirements
[img]: https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/screenshots-and-images
[sup]: https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/support-info
[opc]: https://learn.microsoft.com/en-us/windows/apps/publish/publish-your-app/msix/manage-submission-options
[pol]: https://learn.microsoft.com/en-us/windows/apps/publish/store-policies
