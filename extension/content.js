// Better Spellchecker: runs inside web pages.
//
// What it does, in order:
//   1. Notices when you start typing in a text box.
//   2. Sends the box's text to the engine (inside this extension, never online).
//   3. Draws coloured underlines on top of the page, in its own isolated layer.
//   4. Click an underline → card with fixes, the reason, "Add to dictionary".
//   5. Autocorrects near-certain typos after you finish a word (Ctrl+Z undoes).
//
// There is no network code in this file.

(() => {
  "use strict";
  if (window.__betterSpellchecker) return; // already running in this frame
  window.__betterSpellchecker = true;

  const CHECK_DELAY_MS = 200;     // pause after typing before checking
  const MAX_TEXT_LENGTH = 100_000; // don't check enormous fields
  const MAX_UNDERLINES = 300;

  // ---------------------------------------------------------------------------
  // Settings (stored on this computer by Chrome).
  // ---------------------------------------------------------------------------
  let settings = { autocorrect: true, hideNativeSpellcheck: true, pausedSites: [] };
  const extensionAlive = () => Boolean(chrome.runtime?.id); // false after the extension is reloaded

  chrome.storage.local.get("settings").then(({ settings: stored }) => {
    settings = { ...settings, ...stored };
    if (isPaused()) endSession();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.settings) {
      settings = { ...settings, ...changes.settings.newValue };
      if (isPaused()) endSession();
    }
    // Settings or dictionary changed: re-check what's on screen.
    if (session && (changes.settings || changes.words)) scheduleCheck(0);
  });

  const isPaused = () => settings.pausedSites?.includes(location.hostname);

  /** Ask the engine (via the background) to do something. */
  async function engine(type, payload) {
    if (!extensionAlive()) throw new Error("extension reloaded");
    const reply = await chrome.runtime.sendMessage({ to: "engine", type, payload });
    if (!reply?.ok) throw new Error(reply?.error ?? "no reply");
    return reply.result;
  }

  // ---------------------------------------------------------------------------
  // 1. Which fields do we check?
  // ---------------------------------------------------------------------------
  const TEXT_INPUT_TYPES = new Set(["text", "search", ""]);
  const CODE_EDITORS = ".monaco-editor, .cm-editor, .CodeMirror, .ace_editor, .code-editor";

  /** The checkable field for a focused element, or null. */
  function checkableField(element) {
    if (!element || !(element instanceof HTMLElement)) return null;

    let field = null;
    if (element instanceof HTMLTextAreaElement) {
      field = element;
    } else if (element instanceof HTMLInputElement) {
      field = TEXT_INPUT_TYPES.has(element.type) ? element : null;
    } else if (element.isContentEditable) {
      // Use the outermost editable element (the whole editor, not one paragraph).
      field = element;
      while (field.parentElement?.isContentEditable) field = field.parentElement;
    }
    if (!field) return null;

    // Respect sites and fields that opt out.
    if (field.readOnly || field.disabled) return null;
    if (field.getAttribute("spellcheck") === "false") return null; // usually code or IDs
    if (field.closest('[data-gramm="false"], [data-better-spellchecker="off"]')) return null;
    if (field.closest(CODE_EDITORS)) return null;
    if (/(^|\s)(cc-|one-time-code|username|email|tel|url)/.test(field.getAttribute("autocomplete") ?? "")) return null;
    return field;
  }

  // ---------------------------------------------------------------------------
  // 2. Adapters: one way of reading/writing text per kind of field.
  //    Positions are JavaScript string positions, like the engine's.
  // ---------------------------------------------------------------------------

  /** <textarea> and <input>: plain text. Positions on screen come from a hidden "mirror" copy. */
  class TextControlAdapter {
    constructor(element) {
      this.el = element;
      this.isInput = element instanceof HTMLInputElement;
    }
    getText() { return this.el.value; }
    getCaret() { return this.el.selectionStart === this.el.selectionEnd ? this.el.selectionStart : null; }
    setCaret(offset) { this.el.setSelectionRange(offset, offset); }

    replace(start, end, text) {
      this.el.focus();
      this.el.setSelectionRange(start, end);
      // execCommand keeps Ctrl+Z working and lets the site see a normal edit.
      const ok = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
      if (!ok || this.el.value.slice(start, start + text.length) !== text) {
        this.el.setRangeText(text, start, end, "end");
        this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }

    /** Screen rectangles for each [start, end) range, using a mirror of the field. */
    rectsFor(ranges) {
      const mirror = overlay.mirror;
      const style = getComputedStyle(this.el);
      const box = this.el.getBoundingClientRect();
      const copy = [
        "boxSizing", "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariant", "fontStretch",
        "letterSpacing", "wordSpacing", "lineHeight", "textTransform", "textIndent", "textAlign",
        "tabSize", "direction", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
        "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
      ];
      for (const property of copy) mirror.style[property] = style[property];
      mirror.style.borderStyle = "solid";
      mirror.style.left = box.left + "px";
      mirror.style.top = box.top + "px";
      mirror.style.width = box.width + "px";
      mirror.style.height = box.height + "px";

      // Make room for a vertical scrollbar, exactly as the real field does.
      const scrollbar = this.el.offsetWidth - this.el.clientWidth
        - parseFloat(style.borderLeftWidth) - parseFloat(style.borderRightWidth);
      if (scrollbar > 0) mirror.style.paddingRight = parseFloat(style.paddingRight) + scrollbar + "px";

      const inner = overlay.mirrorInner;
      if (this.isInput) {
        // Single line, vertically centred like a real input.
        mirror.style.display = "flex";
        mirror.style.alignItems = "center";
        inner.style.whiteSpace = "pre";
      } else {
        mirror.style.display = "block";
        inner.style.whiteSpace = "pre-wrap";
        inner.style.overflowWrap = style.overflowWrap === "normal" ? "break-word" : style.overflowWrap;
        inner.style.wordBreak = style.wordBreak;
      }

      const text = this.getText();
      inner.textContent = "";
      const spans = [];
      let cursor = 0;
      for (const [start, end] of ranges) {
        if (start < cursor) { spans.push(null); continue; }
        inner.append(text.slice(cursor, start));
        const span = document.createElement("span");
        span.textContent = text.slice(start, end);
        inner.append(span);
        spans.push(span);
        cursor = end;
      }
      inner.append(text.slice(cursor) + "\u200b");
      mirror.scrollTop = this.el.scrollTop;
      mirror.scrollLeft = this.el.scrollLeft;

      return spans.map((span) => (span ? [...span.getClientRects()] : []));
    }
  }

  /** Rich editors (contenteditable): Gmail, Discord web, Outlook web, many CMSs. */
  const BLOCK_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "H1", "H2", "H3", "H4", "H5", "H6",
    "BLOCKQUOTE", "PRE", "TR", "TABLE", "SECTION", "ARTICLE", "HEADER", "FOOTER", "FIGURE"]);

  class ContentEditableAdapter {
    constructor(element) {
      this.el = element;
      this.segments = []; // [{ node: Text, start: number }] in text order
    }

    /** Flatten the editor into plain text, remembering where each text node sits. */
    getText() {
      let text = "";
      this.segments = [];
      const newline = () => { if (text && !text.endsWith("\n")) text += "\n"; };

      const walk = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
          this.segments.push({ node, start: text.length });
          text += node.nodeValue;
          return;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        const el = /** @type {HTMLElement} */ (node);
        if (el.tagName === "BR") { text += "\n"; return; }
        if (el.tagName === "SCRIPT" || el.tagName === "STYLE") return;
        if (el.getAttribute("contenteditable") === "false") { text += " "; return; } // mentions, chips
        const block = BLOCK_TAGS.has(el.tagName);
        if (block) newline();
        for (const child of el.childNodes) walk(child);
        if (block) newline();
      };
      walk(this.el);
      return text;
    }

    /** Text node + offset for a text position. `preferEnd` picks the earlier node at a boundary. */
    locate(offset, preferEnd = false) {
      for (const segment of this.segments) {
        const length = segment.node.nodeValue.length;
        const inside = preferEnd
          ? offset > segment.start && offset <= segment.start + length
          : offset >= segment.start && offset < segment.start + length;
        if (inside) return { node: segment.node, offset: offset - segment.start };
      }
      return null;
    }

    makeRange(start, end) {
      const from = this.locate(start);
      const to = this.locate(end, true);
      if (!from || !to) return null;
      const range = document.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
      return range;
    }

    getCaret() {
      const selection = this.el.ownerDocument.getSelection();
      if (!selection?.isCollapsed || !selection.anchorNode || !this.el.contains(selection.anchorNode)) return null;
      const segment = this.segments.find((s) => s.node === selection.anchorNode);
      return segment ? segment.start + selection.anchorOffset : null;
    }

    setCaret(offset) {
      const spot = this.locate(offset, true) ?? this.locate(offset);
      if (!spot) return;
      const range = document.createRange();
      range.setStart(spot.node, spot.offset);
      range.collapse(true);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }

    replace(start, end, text) {
      const range = this.makeRange(start, end);
      if (!range) return;
      this.el.focus();
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      // Editors like Gmail and Discord listen for these edits and keep their undo history.
      const ok = text ? document.execCommand("insertText", false, text) : document.execCommand("delete");
      if (!ok) {
        range.deleteContents();
        if (text) range.insertNode(document.createTextNode(text));
        this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
      }
    }

    rectsFor(ranges) {
      return ranges.map(([start, end]) => {
        const rects = [];
        // Measure per text node so element boxes (bold, links) don't sneak in.
        for (const segment of this.segments) {
          const length = segment.node.nodeValue.length;
          const from = Math.max(start, segment.start);
          const to = Math.min(end, segment.start + length);
          if (from >= to) continue;
          const range = document.createRange();
          range.setStart(segment.node, from - segment.start);
          range.setEnd(segment.node, to - segment.start);
          rects.push(...[...range.getClientRects()].filter((r) => r.width > 0));
        }
        return rects;
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. The overlay: underlines and the suggestion card, in an isolated layer
  //    (a "shadow root") so the page's styles can't affect it and vice versa.
  // ---------------------------------------------------------------------------
  const overlay = (() => {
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
        .card { position: fixed; width: 320px; box-sizing: border-box; background: #fff; color: #1d1d1f;
                border: 1px solid #e3e1dc; border-radius: 12px; box-shadow: 0 10px 30px rgba(0,0,0,.18);
                padding: 14px 16px; font: 14.5px/1.45 "Segoe UI", system-ui, sans-serif; display: none; text-align: left; }
        .card.open { display: block; }
        .kind { font-size: 11.5px; font-weight: 650; text-transform: uppercase; letter-spacing: .05em; }
        .kind.spelling { color: #d93025; } .kind.grammar { color: #1a73e8; } .kind.style { color: #188038; }
        .message { margin: 6px 0 10px; }
        .fixes { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
        button { font: inherit; font-size: 14px; border: 1px solid #e3e1dc; background: #fff; color: #1d1d1f;
                 padding: 4px 11px; border-radius: 8px; cursor: pointer; }
        button:hover { background: #f1f0ec; }
        button.primary { background: #1d1d1f; color: #fff; border-color: #1d1d1f; }
        button.primary:hover { background: #3a3a3d; }
        button.link { border: 0; background: none; padding: 2px 0; color: #6b6b70; text-decoration: underline; font-size: 13px; }
        .why { background: #f6f5f2; border-radius: 8px; padding: 8px 10px; font-size: 13px; color: #3c3c40; margin-bottom: 10px; }
        .why b { display: block; font-size: 11.5px; color: #6b6b70; margin-bottom: 2px; }
        .actions { display: flex; gap: 14px; }
      </style>
      <div class="mirror"><div class="mirror-inner"></div></div>
      <div class="bars"></div>
      <div class="card" role="dialog" aria-label="Spelling suggestion">
        <div class="kind"></div>
        <div class="message"></div>
        <div class="fixes"></div>
        <div class="why"><b>Why</b><span class="why-text"></span></div>
        <div class="actions">
          <button class="link add">Add to dictionary</button>
          <button class="link ignore">Ignore</button>
        </div>
      </div>`;
    const $ = (selector) => root.querySelector(selector);
    return {
      host, root,
      mirror: $(".mirror"), mirrorInner: $(".mirror-inner"), bars: $(".bars"), card: $(".card"),
      attach() { if (!host.isConnected) document.documentElement.append(host); },
      $,
    };
  })();

  // ---------------------------------------------------------------------------
  // 4. The session: the field you're typing in, its text and its issues.
  // ---------------------------------------------------------------------------
  let session = null;      // { el, adapter, text, issues, rects, nativeSpellcheck }
  let checkTimer = null;
  let checkGeneration = 0;
  const ignored = new Set(); // "rule|text" dismissed on this page

  function startSession(field) {
    if (session?.el === field) return;
    endSession();
    const adapter = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement
      ? new TextControlAdapter(field)
      : new ContentEditableAdapter(field);
    session = { el: field, adapter, text: adapter.getText(), issues: [], rects: [], nativeSpellcheck: null };

    if (settings.hideNativeSpellcheck) {
      // Hide Chrome's own red squiggles here so they don't double up with ours.
      session.nativeSpellcheck = field.getAttribute("spellcheck");
      field.setAttribute("spellcheck", "false");
    }
    resizeObserver.observe(field);
    overlay.attach();
    scheduleCheck(0);
  }

  function endSession() {
    if (!session) return;
    const { el, nativeSpellcheck } = session;
    if (settings.hideNativeSpellcheck) {
      nativeSpellcheck === null ? el.removeAttribute("spellcheck") : el.setAttribute("spellcheck", nativeSpellcheck);
    }
    resizeObserver.unobserve(el);
    session = null;
    closeCard();
    overlay.bars.textContent = "";
  }

  function scheduleCheck(delay = CHECK_DELAY_MS) {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(runCheck, delay);
  }

  async function runCheck() {
    if (!session || isPaused()) return;
    const current = session;
    const generation = ++checkGeneration;
    const text = current.adapter.getText();
    if (text.length > MAX_TEXT_LENGTH || !text.trim()) {
      current.text = text;
      current.issues = [];
      render();
      return;
    }
    let found;
    try {
      found = await engine("check", { text });
    } catch {
      return; // extension reloaded or engine starting; the next edit will retry
    }
    // Drop results if you typed more, or moved to another field, meanwhile.
    if (generation !== checkGeneration || session !== current) return;
    current.text = text;
    current.issues = found.filter((i) => !ignored.has(i.rule + "|" + i.text)).slice(0, MAX_UNDERLINES);
    render();
    overlay.host.dataset.checked = String(Date.now()); // lets automated tests know a check finished
  }

  /**
   * After an edit, keep underlines that weren't touched and move the ones after
   * the edit, so nothing jumps around while the next check runs.
   */
  function shiftIssues(oldText, newText) {
    let prefix = 0;
    while (prefix < oldText.length && prefix < newText.length && oldText[prefix] === newText[prefix]) prefix++;
    let suffix = 0;
    while (suffix < oldText.length - prefix && suffix < newText.length - prefix
      && oldText[oldText.length - 1 - suffix] === newText[newText.length - 1 - suffix]) suffix++;
    const editEndOld = oldText.length - suffix;
    const delta = newText.length - oldText.length;
    session.issues = session.issues
      .filter((i) => i.end < prefix || i.start >= editEndOld)
      .map((i) => (i.start >= editEndOld ? { ...i, start: i.start + delta, end: i.end + delta } : i));
  }

  // ---------------------------------------------------------------------------
  // 5. Drawing underlines.
  // ---------------------------------------------------------------------------
  let renderQueued = false;
  function queueRender() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  }

  function render() {
    overlay.bars.textContent = "";
    if (!session || !session.el.isConnected) { session && endSession(); return; }
    const { el, adapter, issues } = session;
    const box = el.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;

    // Only draw inside the field's visible area.
    const clip = {
      left: box.left + el.clientLeft, top: box.top + el.clientTop,
      right: box.left + el.clientLeft + el.clientWidth, bottom: box.top + el.clientTop + el.clientHeight,
    };
    if (adapter instanceof ContentEditableAdapter) adapter.getText(); // refresh node positions

    session.rects = adapter.rectsFor(issues.map((i) => [i.start, i.end]));
    const fragment = document.createDocumentFragment();
    session.rects.forEach((rects, index) => {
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
    overlay.bars.append(fragment);
  }

  // ---------------------------------------------------------------------------
  // 6. Suggestion card.
  // ---------------------------------------------------------------------------
  let cardIssue = null;
  const CATEGORY_NAMES = { spelling: "Spelling", grammar: "Grammar & punctuation", style: "Style & clarity" };

  function issueAt(x, y) {
    if (!session) return null;
    const index = session.rects.findIndex((rects) =>
      rects.some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 2 && y <= r.bottom + 3));
    return index >= 0 ? { issue: session.issues[index], rect: session.rects[index][0] } : null;
  }

  function openCard(issue, rect) {
    cardIssue = issue;
    const { card, $ } = overlay;
    $(".kind").textContent = CATEGORY_NAMES[issue.category];
    $(".kind").className = "kind " + issue.category;
    $(".message").textContent = issue.message;
    $(".why-text").textContent = issue.explanation || "No extra explanation for this rule yet.";
    $(".add").style.display = issue.category === "spelling" ? "" : "none";

    const fixes = $(".fixes");
    fixes.textContent = "";
    issue.fixes.forEach((fix, i) => {
      const button = document.createElement("button");
      button.textContent = fix.label;
      if (i === 0) button.className = "primary";
      button.addEventListener("click", () => applyFix(issue, fix.replacement));
      fixes.append(button);
    });

    card.classList.add("open");
    const below = rect.bottom + 8;
    const top = below + card.offsetHeight > innerHeight ? rect.top - card.offsetHeight - 8 : below;
    card.style.top = Math.max(8, top) + "px";
    card.style.left = Math.min(Math.max(8, rect.left), innerWidth - card.offsetWidth - 8) + "px";
  }

  function closeCard() {
    cardIssue = null;
    overlay.card.classList.remove("open");
  }

  function applyFix(issue, replacement) {
    closeCard();
    if (!session) return;
    // Only apply if the text is still what was checked.
    if (session.adapter.getText().slice(issue.start, issue.end) !== issue.text) { scheduleCheck(0); return; }
    session.adapter.replace(issue.start, issue.end, replacement);
  }

  // Keep the focus in the text field when clicking buttons on the card.
  overlay.card.addEventListener("mousedown", (event) => event.preventDefault());
  overlay.$(".ignore").addEventListener("click", () => {
    if (!cardIssue || !session) return;
    ignored.add(cardIssue.rule + "|" + cardIssue.text);
    session.issues = session.issues.filter((i) => !(i.rule === cardIssue.rule && i.text === cardIssue.text));
    closeCard();
    render();
  });
  overlay.$(".add").addEventListener("click", async () => {
    if (!cardIssue) return;
    const word = cardIssue.text.trim();
    closeCard();
    const { words = [] } = await chrome.storage.local.get("words");
    if (!words.includes(word)) await chrome.storage.local.set({ words: [...words, word] });
    // The background updates the engine; storage.onChanged then triggers a re-check.
  });

  // ---------------------------------------------------------------------------
  // 7. Autocorrect: after a space or punctuation, fix the word just finished.
  // ---------------------------------------------------------------------------
  async function maybeAutocorrect(event) {
    if (!settings.autocorrect || event.inputType !== "insertText") return;
    if (!/^[\s.,;:!?)]$/.test(event.data ?? "")) return;
    const current = session;
    const text = current.adapter.getText();
    const caret = current.adapter.getCaret();
    if (caret === null || caret < 2) return;
    const match = text.slice(0, caret - 1).match(/[A-Za-z']+$/);
    if (!match) return;
    const end = caret - 1;
    const start = end - match[0].length;

    let fixed;
    try { fixed = await engine("autocorrect", { word: match[0] }); } catch { return; }
    if (!fixed || session !== current) return;

    // You may have kept typing: re-read and only fix if the word is still there.
    const now = current.adapter.getText();
    if (now.slice(start, end) !== match[0]) return;
    const caretNow = current.adapter.getCaret() ?? caret;
    current.adapter.replace(start, end, fixed);
    const delta = fixed.length - match[0].length;
    current.adapter.getText(); // refresh positions before moving the caret
    current.adapter.setCaret(caretNow >= end ? caretNow + delta : caretNow);
  }

  // ---------------------------------------------------------------------------
  // 8. Wiring it to the page.
  // ---------------------------------------------------------------------------
  const resizeObserver = new ResizeObserver(queueRender);

  document.addEventListener("focusin", (event) => {
    if (!extensionAlive() || isPaused()) return;
    const target = event.composedPath()[0];
    if (overlay.host.contains(target) || target === overlay.host) return;
    const field = checkableField(target);
    if (field) startSession(field);
  }, true);

  document.addEventListener("input", (event) => {
    if (!session || !session.el.contains(event.composedPath()[0])) return;
    const newText = session.adapter.getText();
    shiftIssues(session.text, newText);
    session.text = newText;
    closeCard();
    render();
    maybeAutocorrect(event);
    scheduleCheck();
  }, true);

  // Clicking on an underlined word opens the card.
  document.addEventListener("mouseup", (event) => {
    if (event.button !== 0 || !session) return;
    if (event.composedPath().includes(overlay.host)) return;
    if (!session.el.contains(event.composedPath()[0])) { closeCard(); return; }
    // Let the browser place the caret first, then look under the pointer.
    setTimeout(() => {
      if (!session) return;
      // Don't pop up while you're selecting text by dragging.
      const el = session.el;
      const selecting = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement
        ? el.selectionStart !== el.selectionEnd
        : !document.getSelection()?.isCollapsed;
      if (selecting) return;
      const hit = issueAt(event.clientX, event.clientY);
      hit ? openCard(hit.issue, hit.rect) : closeCard();
    }, 0);
  }, true);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && cardIssue) closeCard();
  }, true);
  document.addEventListener("scroll", () => { closeCard(); queueRender(); }, true);
  addEventListener("resize", () => { closeCard(); queueRender(); });

  // If the field you focus is already focused when we load (e.g. autofocus).
  const initial = checkableField(document.activeElement);
  if (initial && !isPaused()) startSession(initial);
})();
