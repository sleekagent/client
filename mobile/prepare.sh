#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
target="${1:?choose android or apple}"
case "$target" in
  android) ref=ff15093bf3856fea0947923474870b86efb682f0 ;;
  apple) ref=3bca528aca844bbe6b665d8ab5c6724cd261fd54 ;;
  *) exit 2 ;;
esac
dest="vendor/$target"
mkdir -p vendor
if [ ! -d "$dest/.git" ]; then
  git init -q "$dest"
  git -C "$dest" fetch --depth=1 "https://github.com/amnezia-vpn/amneziawg-$target.git" "$ref"
  git -C "$dest" checkout --detach "$ref"
fi
[ "$(git -C "$dest" rev-parse HEAD)" = "$ref" ] || exit 1
if [ "$target" = android ]; then
  git -C "$dest" submodule update --init --recursive
  sed -e 's/include(":ui")/include(":sleek")/' -e 's/26.1.10909125/27.1.12297006/' "$dest/settings.gradle.kts" > vendor/settings.tmp
  mv vendor/settings.tmp "$dest/settings.gradle.kts"
  if [ ! -L "$dest/sleek" ]; then ln -s ../../android "$dest/sleek"; fi
else
  mkdir -p vendor/parser
  for file in TunnelConfiguration+WgQuickConfig String+ArrayConversion; do
    { echo 'import WireGuardKit'; cat "$dest/Sources/Shared/Model/$file.swift"; } > "vendor/parser/$file.swift"
  done
  cd ios
  xcodegen generate
fi
