# Monta o pacote MSIX (AppX) do Windows a partir do executavel de release.
# O Tauri nao gera MSIX: aqui vao o vieta.exe, o manifesto e os icones, pelo makeappx do SDK.
#
#   npx tauri build --no-bundle
#   powershell -ExecutionPolicy Bypass -File scripts\pack-msix.ps1            # gera o .msix
#   powershell -ExecutionPolicy Bypass -File scripts\pack-msix.ps1 -Register  # e instala para teste
#
# O .msix sai sem assinatura (a Store assina). -Register instala a pasta montada, sem certificado;
# exige o Modo de Desenvolvedor do Windows. Desinstalar: Get-AppxPackage Vieta.Teste | Remove-AppxPackage
param([switch]$Register)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$exe = Join-Path $root 'src-tauri\target\release\vieta.exe'
if (-not (Test-Path $exe)) { throw "Falta $exe. Rode antes: npx tauri build --no-bundle" }

$out = Join-Path $root 'src-tauri\target\msix'
$layout = Join-Path $out 'layout'
$icons = Join-Path $out 'icons'

# MSIX exige quatro partes na versao
$version = (Get-Content (Join-Path $root 'src-tauri\tauri.conf.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version + '.0'

# o pacote instalado por -Register roda desta pasta: tirar antes de refazer
if (Get-AppxPackage Vieta.Teste) { Get-AppxPackage Vieta.Teste | Remove-AppxPackage }
if (Test-Path $layout) { Remove-Item $layout -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $layout 'Assets') | Out-Null

Push-Location $root
try { npx tauri icon src-tauri/icons/icon.svg -o $icons | Out-Null } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { throw 'tauri icon falhou' }
foreach ($name in 'StoreLogo.png', 'Square44x44Logo.png', 'Square150x150Logo.png') {
  Copy-Item (Join-Path $icons $name) (Join-Path $layout 'Assets')
}
Copy-Item $exe $layout

$manifest = Get-Content (Join-Path $root 'src-tauri\msix\AppxManifest.xml') -Raw -Encoding UTF8
[IO.File]::WriteAllText((Join-Path $layout 'AppxManifest.xml'), $manifest.Replace('{VERSION}', $version))

$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\makeappx.exe" |
  Sort-Object FullName | Select-Object -Last 1
if (-not $makeappx) { throw 'makeappx.exe nao encontrado: instale o Windows SDK' }
$package = Join-Path $out "Vieta_${version}_x64.msix"
& $makeappx.FullName pack /d $layout /p $package /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'makeappx falhou' }
"Pacote: $package"

if ($Register) {
  Add-AppxPackage -Register (Join-Path $layout 'AppxManifest.xml')
  'Instalado: procure "Vieta" no menu Iniciar.'
}
