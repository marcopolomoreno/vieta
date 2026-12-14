# Monta o pacote MSIX do Vieta (para testar neste computador e, depois, para a Microsoft Store).
#   powershell -ExecutionPolicy Bypass -File scripts\msix.ps1              compila e empacota
#   powershell -ExecutionPolicy Bypass -File scripts\msix.ps1 -Sign        e assina uma cópia para testar
#   -SkipBuild empacota o .exe já compilado
# Não instala nada. Sai em src-tauri\target\msix\. O pacote da loja não é assinado: quem assina é a
# loja. A cópia *_teste.appx é assinada com o certificado local, para instalar com dois cliques, por
# cima do teste anterior. É um app à parte, “Vieta (teste)”, que não interfere no da loja.
param([switch]$SkipBuild, [switch]$Sign)

$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root

function Invoke-Tool([string]$Tool, [string[]]$Arguments) {
    & $Tool @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Tool falhou (código $LASTEXITCODE)" }
}

function Find-SdkTool([string]$Name) {
    $found = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\10.*\x64\$Name" -ErrorAction SilentlyContinue |
        Sort-Object { [version]$_.Directory.Parent.Name } | Select-Object -Last 1
    if (-not $found) { throw "Não achei $Name. Instale o Windows SDK (Visual Studio Installer)." }
    $found.FullName
}

# Certificado de assinatura de código do seu usuário, com o mesmo nome do publisher (o mesmo dos
# outros apps da conta). A senha do .pfx é digitada uma vez, na importação: aqui não há senha.
function Find-SigningCertificate([string]$Subject) {
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object {
        $_.Subject -eq $Subject -and $_.HasPrivateKey -and $_.NotAfter -gt (Get-Date) -and
        $_.EnhancedKeyUsageList.ObjectId -contains '1.3.6.1.5.5.7.3.3'
    } | Sort-Object NotAfter | Select-Object -Last 1
    if (-not $cert) { throw "Falta importar o certificado de assinatura de $Subject para o seu usuário." }
    $cert.Thumbprint
}

$config = Get-Content src-tauri\tauri.conf.json -Raw -Encoding UTF8 | ConvertFrom-Json
if ($config.version -notmatch '^\d+\.\d+\.\d+$') { throw "A versão precisa ser x.y.z (está $($config.version))." }
$version = "$($config.version).0"   # o 4º número é da loja: fica 0

$identity = Get-Content src-tauri\msix\identidade.json -Raw -Encoding UTF8 | ConvertFrom-Json
$reserved = [bool]$identity.name   # o nome sai do Partner Center, ao reservá-lo
if (-not $reserved) { $identity.name = 'Vieta.Teste' }

$makeappx = Find-SdkTool 'makeappx.exe'
$makepri = Find-SdkTool 'makepri.exe'

if (-not $SkipBuild) { Invoke-Tool npx.cmd @('tauri', 'build', '--no-bundle') }
$exe = 'src-tauri\target\release\vieta.exe'
if (-not (Test-Path $exe)) { throw "Não achei $exe. Rode sem -SkipBuild." }

$work = Join-Path $root 'src-tauri\target\msix'
$layout = Join-Path $work 'layout'
if (Test-Path $work) { Remove-Item $work -Recurse -Force }
New-Item -ItemType Directory -Force (Join-Path $layout 'Assets') | Out-Null

Copy-Item $exe (Join-Path $layout 'vieta.exe')
# a licença do app e os avisos dos componentes vão com o pacote (GPL, LGPL, MIT e OFL pedem)
Copy-Item LICENSE, THIRD-PARTY-NOTICES.md $layout
Copy-Item licenses (Join-Path $layout 'licenses') -Recurse

# ícones, todos tirados do mesmo desenho (icon.svg)
$tiles = Join-Path $work 'icones'
$sizes = Join-Path $work 'tamanhos'
Invoke-Tool npx.cmd @('tauri', 'icon', 'src-tauri\icons\icon.svg', '-o', $tiles)
Invoke-Tool npx.cmd @('tauri', 'icon', 'src-tauri\icons\icon.svg', '-o', $sizes, '-p', '16,24,32,48,256')
foreach ($name in 'StoreLogo', 'Square44x44Logo', 'Square150x150Logo') {
    Copy-Item "$tiles\$name.png" "$layout\Assets\$name.png"
}
foreach ($s in 16, 24, 32, 48, 256) {   # barra de tarefas e Explorador, sem a placa do sistema
    Copy-Item "$sizes\${s}x${s}.png" "$layout\Assets\Square44x44Logo.targetsize-$s.png"
    Copy-Item "$sizes\${s}x${s}.png" "$layout\Assets\Square44x44Logo.targetsize-${s}_altform-unplated.png"
    Copy-Item "$sizes\${s}x${s}.png" "$layout\Assets\Square44x44Logo.targetsize-${s}_altform-lightunplated.png"
}

$manifest = Get-Content src-tauri\msix\AppxManifest.xml -Raw -Encoding UTF8
foreach ($pair in @{ name = $identity.name; publisher = $identity.publisher
        publisherDisplayName = $identity.publisherDisplayName; version = $version }.GetEnumerator()) {
    $manifest = $manifest.Replace("{{$($pair.Key)}}", [Security.SecurityElement]::Escape($pair.Value))
}
[IO.File]::WriteAllText((Join-Path $layout 'AppxManifest.xml'), $manifest, (New-Object Text.UTF8Encoding $false))

# índice de recursos: é o que faz o Windows escolher o ícone do tamanho certo
$priConfig = Join-Path $work 'priconfig.xml'
Invoke-Tool $makepri @('createconfig', '/cf', $priConfig, '/dq', 'pt-BR', '/o')
function New-ResourceIndex {
    if (Test-Path "$layout\resources.pri") { Remove-Item "$layout\resources.pri" }
    Invoke-Tool $makepri @('new', '/pr', $layout, '/cf', $priConfig, '/mn', "$layout\AppxManifest.xml", '/of', "$layout\resources.pri", '/o')
}
New-ResourceIndex

$package = Join-Path $work "Vieta_${version}_x64.appx"
Invoke-Tool $makeappx @('pack', '/d', $layout, '/p', $package, '/o')

Write-Host "`nPacote para a loja: $package"
if ($Sign) {
    $thumbprint = Find-SigningCertificate $identity.publisher
    # o Windows não instala por cima um pacote diferente com a mesma versão: cada teste sobe o
    # 4º número (o contador fica fora da pasta que o script apaga)
    $counter = Join-Path $root 'src-tauri\target\msix-teste.txt'
    $revision = 1
    if (Test-Path $counter) { $revision = [int](Get-Content $counter -TotalCount 1) + 1 }
    Set-Content $counter $revision
    $testVersion = "$($config.version).$revision"
    $manifestPath = Join-Path $layout 'AppxManifest.xml'
    $text = [IO.File]::ReadAllText($manifestPath).Replace("Version=`"$version`"", "Version=`"$testVersion`"")
    # identidade própria: o teste convive com o app baixado da loja, sem disputar a versão
    $text = $text -replace '<Identity Name="[^"]*"', '<Identity Name="Vieta.Teste"'
    $text = $text.Replace('>Vieta</DisplayName>', '>Vieta (teste)</DisplayName>').Replace('DisplayName="Vieta"', 'DisplayName="Vieta (teste)"')
    [IO.File]::WriteAllText($manifestPath, $text, (New-Object Text.UTF8Encoding $false))
    New-ResourceIndex

    $signed = Join-Path $work "Vieta_${testVersion}_x64_teste.appx"
    Invoke-Tool $makeappx @('pack', '/d', $layout, '/p', $signed, '/o')
    try { Invoke-Tool (Find-SdkTool 'signtool.exe') @('sign', '/fd', 'SHA256', '/sha1', $thumbprint, $signed) }
    catch { Remove-Item $signed; throw }   # não deixar um "teste" sem assinatura
    Write-Host "Pacote para testar (assinado): $signed"
}
if (-not $reserved) {
    Write-Warning 'Falta o nome do pacote em src-tauri\msix\identidade.json: o pacote sem _teste ainda NÃO serve para a loja.'
}
if ($config.version -match '^0\.') {
    Write-Warning "A loja exige versão com o primeiro número maior que 0 (está $($config.version))."
}
