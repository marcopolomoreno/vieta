#!/usr/bin/env bash
# Gera o Vieta.app assinado (Developer ID) e o .dmg notarizado, para baixar pelo site.
#
#   scripts/release-mac.sh build      compila e assina o .app (não precisa de rede)
#   scripts/release-mac.sh notarizar  notariza o .app, grampeia, monta o .dmg, assina, notariza e grampeia
#   scripts/release-mac.sh tudo       os dois, em sequência
#
# A notarização usa o perfil do Keychain "simufisica-notarizacao" (o mesmo dos outros apps, time
# CQ5T9K3MFD). Outro perfil: NOTARY_PROFILE=... Um perfil novo se cria uma vez, com a senha de app
# digitada por você: xcrun notarytool store-credentials NOME --apple-id SEU_ID --team-id CQ5T9K3MFD
#
# Por padrão só Apple Silicon. Para um app universal (Intel + Apple Silicon): ARQUITETURA=universal
# (precisa de `rustup target add x86_64-apple-darwin`).
set -euo pipefail
cd "$(dirname "$0")/.."

IDENTITY="${APPLE_SIGNING_IDENTITY:-Developer ID Application: Marco Polo Moreno de Souza (CQ5T9K3MFD)}"
PROFILE="${NOTARY_PROFILE:-simufisica-notarizacao}"
if [ "${ARQUITETURA:-}" = universal ]; then
  ALVO=(--target universal-apple-darwin)
  BUNDLE=src-tauri/target/universal-apple-darwin/release/bundle
  SUFIXO=universal
else
  ALVO=()
  BUNDLE=src-tauri/target/release/bundle
  SUFIXO=aarch64
fi
APP="$BUNDLE/macos/Vieta.app"
VERSION="$(node -p "require('./src-tauri/tauri.conf.json').version")"
DMG="$BUNDLE/dmg/Vieta_${VERSION}_${SUFIXO}.dmg"

construir() {
  # Nunca mexer num Vieta aberto: a compilação troca o .app que ele está usando.
  if pgrep -x vieta >/dev/null; then
    echo "Há um Vieta aberto. Feche-o antes de compilar." >&2
    exit 1
  fi
  security find-identity -v -p codesigning | grep -qF "$IDENTITY" \
    || { echo "Identidade não encontrada no Keychain: $IDENTITY" >&2; exit 1; }
  rm -rf "$APP" "$BUNDLE/dmg"
  APPLE_SIGNING_IDENTITY="$IDENTITY" npx tauri build ${ALVO[@]+"${ALVO[@]}"} --bundles app
  echo "== Conferindo a assinatura"
  codesign --verify --deep --strict --verbose=2 "$APP"
  codesign -dvv "$APP" 2>&1 | grep -E "Authority|TeamIdentifier|flags|Timestamp"
}

# Envia, espera o veredito e mostra o log se não for aceito.
notarizar_arquivo() {
  local arquivo="$1" saida id
  saida="$(xcrun notarytool submit "$arquivo" --keychain-profile "$PROFILE" --wait 2>&1)" || true
  echo "$saida"
  if ! grep -q "status: Accepted" <<<"$saida"; then
    id="$(grep -m1 -E "^\s*id:" <<<"$saida" | awk '{print $2}')"
    [ -n "$id" ] && xcrun notarytool log "$id" --keychain-profile "$PROFILE" || true
    echo "Notarização recusada ou interrompida: $arquivo" >&2
    exit 1
  fi
}

notarizar() {
  [ -d "$APP" ] || { echo "Rode antes: scripts/release-mac.sh build" >&2; exit 1; }
  local tmp; tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT

  echo "== Notarizando o .app"
  ditto -c -k --keepParent "$APP" "$tmp/Vieta.zip"
  notarizar_arquivo "$tmp/Vieta.zip"
  xcrun stapler staple "$APP"

  echo "== Montando o .dmg com o .app já grampeado"
  mkdir -p "$tmp/disco" "$BUNDLE/dmg"
  ditto "$APP" "$tmp/disco/Vieta.app"
  ln -s /Applications "$tmp/disco/Applications"
  rm -f "$DMG"
  hdiutil create -volname "Vieta" -srcfolder "$tmp/disco" -fs HFS+ -format UDZO -ov "$DMG"
  codesign --force --sign "$IDENTITY" --timestamp "$DMG"

  echo "== Notarizando o .dmg"
  notarizar_arquivo "$DMG"
  xcrun stapler staple "$DMG"

  echo "== Verificação final"
  xcrun stapler validate "$APP"
  xcrun stapler validate "$DMG"
  spctl -a -vvv -t exec "$APP"
  spctl -a -vvv -t open --context context:primary-signature "$DMG"
  echo "Pronto: $DMG"
}

case "${1:-}" in
  build) construir ;;
  notarizar) notarizar ;;
  tudo) construir; notarizar ;;
  *) sed -n 2,9p "$0"; exit 1 ;;
esac
