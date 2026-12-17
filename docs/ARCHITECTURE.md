# Better Spellchecker — Architecture & Build Plan (proposal)

Status: proposed, awaiting owner approval. See `SPEC.md` for the confirmed requirements.

## 1. Components

```
                    ┌────────────────────────────────────────────┐
                    │  CORE ENGINE  (Rust, built on harper-core)  │
                    │  • Harper's spelling + grammar rules        │
                    │  • Our British -ise layer & extra rules     │
                    │  • Explanations ("why") for every rule      │
                    │  • Personal dictionary + word packs         │
                    │  • Autocorrect typo table                   │
                    └───────────────┬───────────────┬────────────┘
                compiled to WASM    │               │  compiled to native .exe code
                                    ▼               ▼
┌─────────────────────────────────────────┐   ┌──────────────────────────────────────────┐
│ CHROME EXTENSION                        │   │ WINDOWS TRAY APP                          │
│ • Normal text boxes: underlines drawn   │   │ • UI Automation reader: focused text +     │
│   over the page                         │   │   screen position of each word (Word…)     │
│ • Google Docs adapter (see §3)          │   │ • Transparent overlay window that draws    │
│ • Click-to-fix popup + explanation      │   │   the underlines on top of the app         │
│ • Autocorrect inside the browser        │   │ • Keyboard hook for autocorrect-as-you-type│
└──────────────────┬──────────────────────┘   │ • Settings window, ignore list, dictionary │
                   │ Chrome "native messaging" └──────────────────┬───────────────────────┘
                   │ (local pipe, no network)                     │
                   └──────────────► SHARED LOCAL DATA ◄───────────┘
                                    %APPDATA%\BetterSpellchecker\
                                    dictionary.txt, settings.json
```

Everything runs on your computer. Nothing uses the network.

## 2. Core engine
- **Harper** (open source, Apache-2.0, written in Rust) is the base: it already does fast offline spelling and grammar in a few milliseconds per paragraph, and has British English support.
- **Our layer on top:**
  - Strict -ise: flags "-ize/-yze" forms (organize → organise, analyze → analyse) with an exceptions list (size, seize, capsize, prize…).
  - Missing British rules and any Harper rules that don't suit -ise style.
  - A plain-English "why" for every suggestion.
  - Personal dictionary and word packs, checked before anything is flagged.
  - A conservative autocorrect table: only near-certain typos.
- One engine, two builds: WebAssembly for Chrome and native code for the Windows app. Both front ends always give identical results.

## 3. Google Docs (your #1 app). Honest version.
Google Docs draws text on a `<canvas>`, so a normal extension can't see the words or where they are. Google switches on a readable "annotated" version only for extensions on a private allowlist. Harper isn't on it. Its extension works in Docs by **identifying itself to Docs as one of the approved extensions**, and its own docs say Google could break this at any time.

Options:
- **A. Do what Harper does.** Our extension presents an approved extension's ID, Docs exposes the text and positions, and we draw true in-place underlines.
  - Best experience.
  - Not sanctioned by Google. It amounts to impersonating another extension to Docs, which goes against how Google intends this to work.
  - Could break without warning.
  - For a private, unpublished extension the practical risk is breakage, not your account. It still isn't "allowed", and it couldn't be published on the Chrome Web Store.
- **B. Accessibility route (sanctioned).** You turn on Docs' *Tools → Accessibility → Screen reader support*. The Windows app reads the text through Chrome's accessibility tree and draws underlines with its overlay.
  - Within the rules.
  - Underline positions are less precise, and it's slower to update while you type fast.
- **C. Apply to Google for allowlisting.** Realistically not granted for a personal project.

**Recommendation: A, with B as an automatic fallback whenever A stops working.** Your decision.

## 4. Microsoft Word (desktop)
Word exposes its text and word positions through **Windows UI Automation**, so the tray app handles Word with the same overlay as every other app. You don't need a Word add-in.
- Office web add-ins (Office.js) can't draw squiggles inside the document.
- A COM add-in is a fallback only if UI Automation proves unreliable in your Word version.

Word's own red squiggles will double up with ours. I'll suggest turning Word's spelling check off, or the app can ignore Word's spelling and only add grammar and style. That's your choice later.

## 5. Everything else on Windows
- **UI Automation:** reads the focused text field and asks for the screen rectangle of each word. Works in most standard Windows apps, Outlook, Notepad, many others.
- **Not every app exposes text:**
  - Some Electron apps (Discord desktop, Canva desktop) expose little or nothing.
  - Games and remote-desktop windows expose nothing.
  - Apps running as administrator can't be read unless our app also runs as admin.
- **Fallback for those apps:** a hotkey. Select text, press the hotkey, and a popup checks it; "Apply" pastes the fixed text back. It uses the clipboard and restores your clipboard afterwards. Not in your confirmed spec, so it's optional. See open questions.
- **Chrome windows** are skipped by the tray app because the extension handles them, so you don't get double underlines.
- **Password fields** are always skipped (UI Automation marks them).

## 6. Autocorrect as you type
- **In Chrome:** the extension watches typing and replaces the word in the page.
- **Elsewhere:** a Windows keyboard hook tracks the word you're typing. On space or punctuation it replaces a near-certain typo, the same technique AutoHotkey uses.
- **Ctrl+Z undoes it**, and words in your dictionary are never touched.
- **Risk:** some games' anti-cheat systems dislike keyboard hooks and simulated keys. That's why an ignore list matters, with games off by default.

## 7. Speed, memory, offline
- **Spelling:** checked when a word ends, typically **< 10 ms** in the engine.
- **Grammar and style:** checked ~150 ms after you pause typing, only on the paragraph you're in, never the whole document.
- **Reading text through UI Automation** is the slow part (tens of ms). We read only the focused paragraph and the visible area.
- **Targets:**
  - Underline appears < 100 ms after a word ends.
  - Tray app < 80 MB RAM.
  - Extension < 50 MB.
  - Near-zero CPU when idle.
- **Fully offline:** no network permission is requested, and the code has no network code.

## 8. Where it beats Grammarly and Harper
| Advantage | vs | How |
|---|---|---|
| Strict British -ise enforced everywhere | Both (Grammarly's British mode accepts -ize, as does Harper) | Our dialect layer in the shared engine |
| Fully private, no account, no cloud | Grammarly | Everything local, no network code |
| Instant, no server round-trip | Grammarly | Local Rust engine |
| Word desktop + other Windows apps with in-place underlines | Harper (browser/editors only, to my knowledge) | Tray app + UI Automation overlay |
| Autocorrect as you type | Harper | Keyboard hook / extension |
| Same results in every app, one dictionary | Both | One engine, shared local dictionary |
| Every suggestion explains why | Harper (short messages) | Explanation text for every rule |
| Technical word packs | Both | Packs loaded into the shared dictionary |

**Honest limit:** Grammarly's AI catches some subtle grammar and meaning errors that a rules engine can't, e.g. awkward phrasing or a wrong-but-real word in an unusual context. Going AI-free (your choice) trades that for privacy, speed and predictability. We'll close the gap with extra rules where we can.

## 9. Trade-offs
- **Google Docs via option A:** best UX, but unsanctioned and fragile. Option B fallback reduces the damage.
- **Overlays drawn over other apps:** can briefly lag behind during fast scrolling or window dragging (Grammarly desktop has the same issue).
- **Apps that hide their text:** get the hotkey fallback at best, not underlines.
- **Unsigned personal app:** Windows SmartScreen will warn the first time you run the installer ("More info → Run anyway"). Code signing costs money and isn't needed for personal use.
- **Unpacked Chrome extension:** you load it once via Developer mode. Chrome may show a "developer mode extensions" reminder.
- **Rules-only grammar:** predictable and private, but less clever than AI.
- **Building on Harper:** saves months, and we inherit its quality. Our British layer must be kept in step when we update Harper.

## 10. Build plan (each milestone is something you can try)
Builds run on GitHub (GitHub Actions on a Windows machine). You download the results; you never compile anything.

- **M1 — Engine + test page.**
  - Core engine with the British -ise layer, explanations and personal dictionary.
  - A single web page that runs the engine **inside your browser, offline**: paste text, see underlines, click for fixes.
  - *Test:* open the page, paste some writing.
- **M2 — Chrome extension, normal sites.**
  - Underlines, click-to-fix, "why", add-to-dictionary in ordinary text boxes (Gmail, forms, comment boxes).
  - Autocorrect in the browser.
- **M3 — Google Docs.**
  - The chosen Docs approach (A and/or B) in the extension.
- **M4 — Windows tray app.**
  - Installer, tray icon, settings window, ignore list.
  - Shared dictionary with the extension.
- **M5 — In-place underlines in Word.**
  - UI Automation reader + overlay, tuned for Word, then tested on Outlook/Notepad and other apps.
- **M6 — Autocorrect everywhere.**
  - Keyboard hook with ignore list and Ctrl+Z.
- **M7 — Word packs + polish.**
  - Technical packs, performance tuning, startup with Windows.
- **(Optional) M8 — Hotkey fallback** for apps that hide their text.

After each milestone: what changed, exact steps to try it, and I wait for your go-ahead.
