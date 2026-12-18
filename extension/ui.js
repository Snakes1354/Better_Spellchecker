// Shared by every in-page script (normal websites and Google Docs):
// talking to the engine, settings, the underline layer and the suggestion card.
// Loaded before content.js / docs.js; exposes one object, `BetterSpellchecker`.
// There is no network code in this file.

globalThis.BetterSpellchecker ??= (() => {
  "use strict";

  const CATEGORY_NAMES = { spelling: "Spelling", grammar: "Grammar & punctuation", style: "Style & clarity" };

  /** False once the extension has been reloaded/updated (this old copy should go quiet). */
  const extensionAlive = () => Boolean(chrome.runtime?.id);

  /** Ask the engine (via the background) to do something. */
  async function engine(type, payload) {
    if (!extensionAlive()) throw new Error("extension reloaded");
    const reply = await chrome.runtime.sendMessage({ to: "engine", type, payload });
    if (!reply?.ok) throw new Error(reply?.error ?? "no reply");
    return reply.result;
  }

  // ---------------------------------------------------------------------------
  // Settings (stored on this computer by Chrome).
  // ---------------------------------------------------------------------------
  const settings = { autocorrect: true, hideNativeSpellcheck: true, pausedSites: [] };
  const settingsListeners = [];

  chrome.storage.local.get("settings").then(({ settings: stored }) => {
    Object.assign(settings, stored);
    settingsListeners.forEach((fn) => fn({ settings: true }));
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.settings) Object.assign(settings, changes.settings.newValue);
    if (changes.settings || changes.words) {
      settingsListeners.forEach((fn) => fn({ settings: Boolean(changes.settings), words: Boolean(changes.words) }));
    }
  });

  /** Call `fn` whenever settings or the dictionary change. */
  const onSettingsChange = (fn) => settingsListeners.push(fn);
  const isPaused = () => settings.pausedSites?.includes(location.hostname);

  async function addWord(word) {
    word = word.trim();
    const { words = [] } = await chrome.storage.local.get("words");
    if (word && !words.includes(word)) await chrome.storage.local.set({ words: [...words, word] });
    // The background tells the engine; onSettingsChange listeners then re-check.
  }

  /**
   * After an edit, keep underlines that weren't touched and move the ones after
   * the edit, so nothing jumps around while the next check runs.
   */
  function shiftIssues(issues, oldText, newText) {
    let prefix = 0;
    while (prefix < oldText.length && prefix < newText.length && oldText[prefix] === newText[prefix]) prefix++;
    let suffix = 0;
    while (suffix < oldText.length - prefix && suffix < newText.length - prefix
      && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix++;
    const editEndOld = oldText.length - suffix;
    const delta = newText.length - oldText.length;
    return issues
      .filter((i) => i.end < prefix || i.start >= editEndOld)
      .map((i) => (i.start >= editEndOld ? { ...i, start: i.start + delta, end: i.end + delta } : i));
  }

  // ---------------------------------------------------------------------------
  // The overlay: underlines, the card and a notice, in an isolated layer
  // (a "shadow root") so the page's styles can't affect it and vice versa.
  // ---------------------------------------------------------------------------
  function createOverlay() {
    const host = document.createElement("better-spellchecker");
    host.style.cssText = "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .mirror { position: fixed; visibility: hidden; overflow: hidden; pointer-events: none; border-color: transparent; margin: 0; }
        .bar { position: fixed; height: 2px; border-radius: 1px; pointer-events: none; }
        .bar.spelling { background: #d93025; }
        .bar.grammar  { background: #1a73e8; }
        .bar.style    { background: #188038; }
        .card, .notice { font: 14.5px/1.45 "Segoe UI", system-ui, sans-serif; color: #1d1d1f; text-align: left; }
        .card { position: fixed; width: 320px; box-sizing: border-box; background: #fff;
                border: 1px solid #e3e1dc; border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.18);
                padding: 14px 16px; display: none; }
        .card.open { display: block; }
        .kind { font-size: 11.5px; font-weight: 650; text-transform: uppercase; letter-spacing: .05em; }
        .kind.spelling { color: #d93025; } .kind.grammar { color: #1a73e8; } .kind.style { color: #188038; }
        .message { margin: 6px 0 10px; }
        .fixes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        .fixes:empty { display: none; }
        .fix-note { font-size: 13px; color: #6b6b70; margin: -4px 0 10px; }
        .fix-note:empty { display: none; }
        button { font: inherit; font-size: 14px; border: 1px solid #e3e1dc; background: #fff; color: #1d1d1f;
                 padding: 4px 11px; border-radius: 8px; cursor: pointer; }
        button:hover { background: #f1f0ec; }
        button:disabled { opacity: .55; cursor: default; }
        button.primary { background: #1d1d1f; color: #fff; border-color: #1d1d1f; }
        button.primary:hover { background: #3a3a3d; }
        button.link { border: 0; background: none; padding: 2px 0; color: #6b6b70; text-decoration: underline; font-size: 13px; }
        .why { background: #f6f5f2; border-radius: 8px; padding: 8px 10px; font-size: 13px; color: #3c3c40; margin-bottom: 10px; }
        .why b { display: block; font-size: 11.5px; color: #6b6b70; margin-bottom: 2px; }
        .actions { display: flex; gap: 14px; }
        .notice { position: fixed; right: 16px; bottom: 16px; max-width: 340px; background: #fff; border: 1px solid #e3e1dc;
                  border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.18); padding: 12px 14px; display: none; font-size: 13.5px; }
        .notice.open { display: block; }
        .notice b { display: block; margin-bottom: 4px; }
        .notice button { margin-top: 8px; font-size: 13px; }
      </style>
      <div class="mirror"><div class="mirror-inner"></div></div>
      <div class="bars"></div>
      <div class="card" role="dialog" aria-label="Spelling suggestion">
        <div class="kind"></div>
        <div class="message"></div>
        <div class="fixes"></div>
        <div class="fix-note"></div>
        <div class="why"><b>Why</b><span class="why-text"></span></div>
        <div class="actions">
          <button class="link add">Add to dictionary</button>
          <button class="link ignore">Ignore</button>
        </div>
      </div>
      <div class="notice" role="status"><b class="notice-title"></b><span class="notice-text"></span><br><button class="notice-close">OK</button></div>`;
    const $ = (selector) => root.querySelector(selector);

    let cardIssue = null;
    let handlers = null;

    // Keep focus in the text field when clicking the card's buttons.
    $(".card").addEventListener("mousedown", (event) => event.preventDefault());
    $(".ignore").addEventListener("click", () => { const issue = cardIssue; overlay.closeCard(); handlers?.onIgnore(issue); });
    $(".add").addEventListener("click", () => { const issue = cardIssue; overlay.closeCard(); addWord(issue.text); });
    $(".notice-close").addEventListener("click", () => $(".notice").classList.remove("open"));

    const overlay = {
      host, root, $,
      mirror: $(".mirror"),
      mirrorInner: $(".mirror-inner"),

      attach() { if (!host.isConnected) document.documentElement.append(host); },
      contains: (event) => event.composedPath().includes(host),

      /** Draw underlines. `rectsPerIssue[i]` are screen rectangles for issues[i]. */
      drawBars(issues, rectsPerIssue, clip) {
        const bars = $(".bars");
        bars.textContent = "";
        const fragment = document.createDocumentFragment();
        rectsPerIssue.forEach((rects, index) => {
          for (const rect of rects) {
            const left = Math.max(rect.left, clip.left);
            const right = Math.min(rect.right, clip.right);
            const y = rect.bottom - 1;
            if (right <= left || y < clip.top || y > clip.bottom + 2) continue;
            const bar = document.createElement("div");
            bar.className = "bar " + issues[index].category;
            bar.style.left = left + "px";
            bar.style.top = y + "px";
            bar.style.width = right - left + "px";
            fragment.append(bar);
          }
        });
        bars.append(fragment);
      },
      clearBars() { $(".bars").textContent = ""; },

      /**
       * Show the card under `rect`.
       * options.onFix(issue, replacement), options.onIgnore(issue),
       * options.fixNote: text shown when one-click fixes aren't possible.
       */
      openCard(issue, rect, options) {
        cardIssue = issue;
        handlers = options;
        const card = $(".card");
        $(".kind").textContent = CATEGORY_NAMES[issue.category];
        $(".kind").className = "kind " + issue.category;
        $(".message").textContent = issue.message;
        $(".why-text").textContent = issue.explanation || "No extra explanation for this rule yet.";
        $(".add").style.display = issue.category === "spelling" ? "" : "none";
        $(".fix-note").textContent = options.fixNote ?? "";

        const fixes = $(".fixes");
        fixes.textContent = "";
        issue.fixes.forEach((fix, i) => {
          const button = document.createElement("button");
          button.textContent = fix.label;
          if (i === 0) button.className = "primary";
          button.disabled = Boolean(options.fixNote);
          button.addEventListener("click", () => { overlay.closeCard(); options.onFix(issue, fix.replacement); });
          fixes.append(button);
        });

        card.classList.add("open");
        const below = rect.bottom + 8;
        const top = below + card.offsetHeight > innerHeight ? rect.top - card.offsetHeight - 8 : below;
        card.style.top = Math.max(8, top) + "px";
        card.style.left = Math.min(Math.max(8, rect.left), innerWidth - card.offsetWidth - 8) + "px";
      },
      closeCard() {
        cardIssue = null;
        $(".card").classList.remove("open");
      },
      get cardOpen() { return cardIssue !== null; },

      /** A small message in the bottom-right corner. */
      showNotice(title, text) {
        $(".notice-title").textContent = title;
        $(".notice-text").textContent = text;
        $(".notice").classList.add("open");
      },
    };
    return overlay;
  }

  /** Index of the issue whose rectangles contain the point, or -1. */
  function hitTest(rectsPerIssue, x, y) {
    return rectsPerIssue.findIndex((rects) =>
      rects.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 2 && y <= r.bottom + 3));
  }

  return {
    engine, extensionAlive, settings, onSettingsChange, isPaused, addWord, shiftIssues,
    createOverlay, hitTest,
    AUTOCORRECT_TRIGGER: /^[\s.,;:!?)]$/,
    MAX_TEXT_LENGTH: 100_000,
    MAX_UNDERLINES: 300,
  };
})();
