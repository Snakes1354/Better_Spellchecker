#!/usr/bin/env bash
# Builds dist/better-spellchecker-test.html: one self-contained offline page
# with the whole engine inside it. Needs: Rust, the wasm32 target, and
# wasm-bindgen-cli 0.2.130 (cargo install wasm-bindgen-cli --version 0.2.130).
set -euo pipefail
cd "$(dirname "$0")/.."

cargo build -p bs_wasm --release --target wasm32-unknown-unknown
rm -rf target/bindgen
wasm-bindgen --target no-modules --no-typescript --out-dir target/bindgen \
  target/wasm32-unknown-unknown/release/bs_wasm.wasm

mkdir -p dist
node scripts/inline-test-page.mjs \
  web/test-page/template.html target/bindgen/bs_wasm.js target/bindgen/bs_wasm_bg.wasm \
  dist/better-spellchecker-test.html
