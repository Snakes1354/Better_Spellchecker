#!/usr/bin/env bash
# Builds the Chrome extension into dist/better-spellchecker-extension/ and a zip.
# Needs: Rust, the wasm32 target, wasm-bindgen-cli 0.2.130, and `zip`.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT=dist/better-spellchecker-extension
cargo build -p bs_wasm --release --target wasm32-unknown-unknown

rm -rf "$OUT" && mkdir -p "$OUT"
cp -r extension/. "$OUT"/
# The engine, as an ES module + .wasm file loaded by engine-worker.js.
wasm-bindgen --target web --no-typescript --out-dir "$OUT/engine" \
  target/wasm32-unknown-unknown/release/bs_wasm.wasm

rm -f dist/better-spellchecker-extension.zip
(cd dist && zip -qr better-spellchecker-extension.zip better-spellchecker-extension)
echo "Built $OUT and dist/better-spellchecker-extension.zip ($(du -h dist/better-spellchecker-extension.zip | cut -f1))"
