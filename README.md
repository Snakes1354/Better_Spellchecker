# Better Spellchecker

A private, offline spelling, grammar and style checker for British English (-ise),
built on [Harper](https://writewithharper.com)'s open-source engine.

- Spec: [`docs/SPEC.md`](docs/SPEC.md)
- Architecture and build plan: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

## Status
- **M1 (done): engine + offline test page.** `dist/better-spellchecker-test.html`:
  open it in Chrome, paste text, click underlines.
- **M2 (done): Chrome extension for normal websites.** Underlines in text boxes and rich
  editors (Gmail, Discord web, comment boxes), fix card with explanation, dictionary,
  autocorrect, pause per site.
- **M3 (done, needs a real-Docs check): Google Docs.** Option A (Docs' annotated text
  layer, as Harper does) gives underlines, one-click fixes and autocorrect; if Google
  switches that off, option B gives underlines without one-click fixes, or a notice.

## Layout
| Path | What it is |
|---|---|
| `crates/core` | The checking engine: Harper + strict -ise + US→UK spellings + wordiness + explanations + dictionary + autocorrect |
| `crates/wasm` | The engine compiled for browsers |
| `web/test-page` | The test page template |
| `extension` | The Chrome extension (engine runs in a hidden offscreen page) |
| `extension/docs-main.js`, `extension/docs.js` | Google Docs support |
| `tests/e2e` | Browser tests, including a stand-in Google Docs page |
| `scripts/` | Build scripts |

## For developers
```bash
cargo test -p bs_core --release                       # engine tests
cargo run -p bs_core --release --example check -- "Some text"   # check text from the terminal
./scripts/build-test-page.sh                          # builds dist/better-spellchecker-test.html
./scripts/build-extension.sh                          # builds dist/better-spellchecker-extension(.zip)
```
The test page build needs the `wasm32-unknown-unknown` Rust target and
`cargo install wasm-bindgen-cli --version 0.2.130`.

Harper is licensed under Apache-2.0.
