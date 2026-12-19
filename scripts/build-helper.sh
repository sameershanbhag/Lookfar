#!/bin/sh
# Builds the Swift helper in release mode and copies it to build/bin/lookfar-helper,
# where Electron (dev) and electron-builder (packaging) pick it up.
set -eu
cd "$(dirname "$0")/.."

PKG=native/LookfarHelper
swift build -c release --package-path "$PKG" --product lookfar-helper
BIN_DIR="$(swift build -c release --package-path "$PKG" --show-bin-path)"

mkdir -p build/bin
cp "$BIN_DIR/lookfar-helper" build/bin/lookfar-helper
file build/bin/lookfar-helper
