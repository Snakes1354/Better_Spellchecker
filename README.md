# Better Spellchecker

A private, offline spelling, grammar and style checker for British English (-ise),
built on [Harper](https://writewithharper.com)'s open-source engine.

- Spec: [`docs/SPEC.md`](docs/SPEC.md)
- Architecture and build plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## Status
- **M1 (done): engine + offline test page.** `dist/better-spellchecker-test.html`:
  open it in Chrome, paste text, click underlines.

## Layout
| Path | What it is |
|---|---|
| `crates/core` | The checking engine: Harper + strict -ise + US→UK spellings + wordiness + explanations + dictionary + autocorrect |
| `crates/wasm` | The engine compiled for browsers |
| `web/test-page` | The test page template |
| `scripts/` | Build scripts |

## For developers
```bash
cargo test -p bs_core --release                       # engine tests
cargo run -p bs_core --release --example check -- "Some text"   # check text from the terminal
./scripts/build-test-page.sh                          # builds dist/better-spellchecker-test.html
```
The test page build needs the `wasm32-unknown-unknown` Rust target and
`cargo install wasm-bindgen-cli --version 0.2.130`.

Harper is licensed under Apache-2.0.
