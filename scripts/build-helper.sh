#!/bin/sh
# Builds the Swift helper in release mode and copies it to build/bin/lookfar-helper,
# where Electron (dev) and electron-builder (packaging) pick it up.
set -eu
cd "$(dirname "$0")/.."

PKG=native/LookfarHelper
swift build -c release --package-path "$PKG" --product lookfar-helper
BIN_DIR="$(swift build -c release --package-path "$PKG" --show-bin-path)"

mkdir -p build/bin
# Copy then rename, never overwrite in place: macOS caches a binary's code signature per file,
# and running a file whose bytes changed underneath it gets the process killed (SIGKILL).
cp "$BIN_DIR/lookfar-helper" build/bin/lookfar-helper.tmp
mv -f build/bin/lookfar-helper.tmp build/bin/lookfar-helper
file build/bin/lookfar-helper
