// Better Spellchecker for Google Docs.
//
// Docs draws text on a canvas, but (with option A, see docs-main.js) it also
// draws an invisible text layer: one SVG <rect aria-label="words…"> per run of
// text on screen. This script:
//   1. reads those labels to rebuild the text you can see,
//   2. checks it with the engine,
//   3. measures where each word sits inside its rect and draws underlines,
//   4. applies fixes and autocorrect through docs-main.js (Docs' own interface).
//
// Fallbacks (option B), when Google switches option A off:
//   * If the text layer is still drawn (e.g. with Docs' "screen reader support"
//     turned on), you still get underlines and explanations, but fixes must be
//     typed by hand.
//   * If nothing can be read, a notice explains what to try.
// There is no network code in this file.

(() => {
  "use strict";
  if (window.top !== window || window.__betterSpellcheckerDocs) return;
  window.__betterSpellcheckerDocs = true;

  const BS = globalThis.BetterSpellchecker;
  const { engine, settings, isPaused } = BS;
  const overlay = BS.createOverlay();

  const EDITOR = ".kix-appview-editor";
  const TEXT_RECTS = "rect[aria-label]";
  const TEXT_INPUT_IFRAME = ".docs-texteventtarget-iframe";
  const CHECK_DELAY_MS = 250;
  const CONTEXT_CHARS = 40; // words around a fix, used to find it in the full document

  let editor = null;
  let model = { text: "", segments: [] }; // what's on screen, as text + where each run sits
  let issues = [];
  let rects = [];          // screen rectangles per issue (for drawing and clicking)
  let apiAvailable = false; // can we apply fixes (option A working)?
  let checkTimer = null;
  let checkGeneration = 0;
  const ignored = new Set();

  // ---------------------------------------------------------------------------
  // Talking to docs-main.js (runs in Docs' own page) through DOM events.
  // ---------------------------------------------------------------------------
  let nextRequestId = 0;
  const pendingRequests = new Map();
  document.addEventListener("better-spellchecker:docs-response", (event) => {
    let response;
    try { response = JSON.parse(event.detail); } catch { return; }
    const resolve = pendingRequests.get(response.id);
    pendingRequests.delete(response.id);
    resolve?.(response.ok ? response.result : null);
  });
  function bridge(type, payload = {}, timeoutMs = 3000) {
    return new Promise((resolve) => {
      const id = "r" + nextRequestId++;
      pendingRequests.set(id, resolve);
      document.dispatchEvent(new CustomEvent("better-spellchecker:docs-request", {
        detail: JSON.stringify({ ...payload, id, type }),
      }));
      setTimeout(() => { if (pendingRequests.delete(id)) resolve(null); }, timeoutMs);
    });
  }

  // ---------------------------------------------------------------------------
  // 1. Rebuild the visible text from Docs' text layer.
  // ---------------------------------------------------------------------------
  const measureContext = document.createElement("canvas").getContext("2d");

  function readModel() {
    const nodes = editor ? [...editor.querySelectorAll(TEXT_RECTS)] : [];
    const runs = [];
    for (const node of nodes) {
      const label = (node.getAttribute("aria-label") ?? "").replace(/\u00a0/g, " ");
      if (!label) continue;
      const box = node.getBoundingClientRect();
      if (box.width <= 0 || box.height <= 0) continue;
      runs.push({ node, label, box, font: node.getAttribute("data-font-css") || "" });
    }

    // Reading order: top to bottom, then left to right within a line.
    runs.sort((a, b) => (Math.abs(a.box.top - b.box.top) < Math.min(a.box.height, b.box.height) / 2
      ? a.box.left - b.box.left
      : a.box.top - b.box.top));

    const rightEdge = Math.max(0, ...runs.map((r) => r.box.right));
    let text = "";
    let previous = null;
    for (const run of runs) {
      if (previous) {
        const sameLine = Math.abs(run.box.top - previous.box.top) < previous.box.height / 2;
        if (!sameLine) {
          // A new paragraph if there's extra space above, or the last line stopped short.
          const gap = run.box.top - previous.box.bottom;
          const shortLine = previous.box.right < rightEdge - previous.box.height * 3;
          if (gap > previous.box.height * 0.6 || shortLine) text += "\n";
          else if (!/\s$/.test(text) && !/^\s/.test(run.label)) text += " ";
        }
      }
      run.start = text.length;
      text += run.label;
      previous = run;
    }
    return { text, segments: runs };
  }

  /** Screen x-position of character `index` inside a run. */
  function xAt(run, index) {
    measureContext.font = run.font || "15px Arial";
    const full = measureContext.measureText(run.label).width;
    const scale = full > 0 ? run.box.width / full : 1; // corrects for zoom
    return run.box.left + measureContext.measureText(run.label.slice(0, index)).width * scale;
  }

  function rectsFor(start, end) {
    const result = [];
    for (const run of model.segments) {
      const from = Math.max(start, run.start);
      const to = Math.min(end, run.start + run.label.length);
      if (from >= to) continue;
      const left = xAt(run, from - run.start);
      const right = xAt(run, to - run.start);
      result.push({ left, right, top: run.box.top, bottom: run.box.bottom });
    }
    return result;
  }

  // ---------------------------------------------------------------------------
  // 2. Checking and drawing.
  // ---------------------------------------------------------------------------
  function render() {
    if (!editor || isPaused()) { overlay.clearBars(); rects = []; return; }
    rects = issues.map((issue) => rectsFor(issue.start, issue.end));
    const box = editor.getBoundingClientRect();
    overlay.drawBars(issues, rects, { left: box.left, top: box.top, right: box.right, bottom: box.bottom });
  }

  function scheduleCheck(delay = CHECK_DELAY_MS) {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(runCheck, delay);
  }

  async function runCheck() {
    if (!editor || isPaused()) return;
    const generation = ++checkGeneration;
    const text = model.text;
    if (!text.trim() || text.length > BS.MAX_TEXT_LENGTH) { issues = []; render(); return; }
    let found;
    try { found = await engine("check", { text }); } catch { return; }
    if (generation !== checkGeneration || text !== model.text) return; // text changed meanwhile
    issues = found.filter((i) => !ignored.has(i.rule + "|" + i.text)).slice(0, BS.MAX_UNDERLINES);
    render();
    overlay.host.dataset.checked = String(Date.now()); // lets automated tests know a check finished
  }

  /** Docs redrew something (typing, scrolling, zoom): re-read and redraw. */
  let refreshQueued = false;
  function queueRefresh() {
    if (refreshQueued) return;
    refreshQueued = true;
    requestAnimationFrame(() => {
      refreshQueued = false;
      watchTyping(); // Docs sometimes replaces its hidden typing frame
      const next = readModel();
      if (next.text !== model.text) {
        issues = BS.shiftIssues(issues, model.text, next.text);
        model = next;
        overlay.closeCard();
        scheduleCheck();
      } else {
        model = next; // same words, new positions (scrolling)
      }
      render();
    });
  }

  // ---------------------------------------------------------------------------
  // 3. Clicking an underline, and applying fixes.
  // ---------------------------------------------------------------------------
  async function applyFix(issue, replacement) {
    const result = await bridge("replace", {
      expected: issue.text,
      replacement,
      before: model.text.slice(Math.max(0, issue.start - CONTEXT_CHARS), issue.start),
      after: model.text.slice(issue.end, issue.end + CONTEXT_CHARS),
    });
    if (!result?.applied) {
      overlay.showNotice("Couldn't apply that fix", "Docs didn't accept the change. Please edit this word by hand.");
    }
  }

  addEventListener("mouseup", (event) => {
    if (event.button !== 0 || !editor || overlay.contains(event)) return;
    if (!editor.contains(event.target)) { overlay.closeCard(); return; }
    const index = BS.hitTest(rects, event.clientX, event.clientY);
    if (index < 0) { overlay.closeCard(); return; }
    overlay.openCard(issues[index], rects[index][0], {
      onFix: applyFix,
      onIgnore(issue) {
        ignored.add(issue.rule + "|" + issue.text);
        issues = issues.filter((i) => !(i.rule === issue.rule && i.text === issue.text));
        render();
      },
      fixNote: apiAvailable ? null
        : "One-click fixes aren't available in Docs right now. Click the word in your document and type the fix.",
    });
  }, true);

  addEventListener("keydown", (event) => { if (event.key === "Escape") overlay.closeCard(); }, true);

  // ---------------------------------------------------------------------------
  // 4. Autocorrect. Typing in Docs goes into a hidden frame; we watch its keys.
  // ---------------------------------------------------------------------------
  const watchedFrames = new WeakSet();
  function watchTyping() {
    const frameDoc = document.querySelector(TEXT_INPUT_IFRAME)?.contentDocument;
    if (!frameDoc || watchedFrames.has(frameDoc)) return;
    watchedFrames.add(frameDoc);
    frameDoc.addEventListener("keydown", (event) => {
      if (!settings.autocorrect || !apiAvailable || isPaused()) return;
      if (event.ctrlKey || event.metaKey || event.altKey || !BS.AUTOCORRECT_TRIGGER.test(event.key)) return;
      setTimeout(autocorrectLastWord, 30); // let Docs insert the character first
    }, true);
  }

  async function autocorrectLastWord() {
    const context = await bridge("context");
    if (!context?.selection || context.selection.start !== context.selection.end) return;
    const caret = context.selection.end;
    const match = context.text.slice(0, caret - 1).match(/[A-Za-z']+$/);
    if (!match) return;
    const start = caret - 1 - match[0].length;
    let fixed;
    try { fixed = await engine("autocorrect", { word: match[0] }); } catch { return; }
    if (!fixed) return;
    await bridge("replace", {
      expected: match[0], replacement: fixed, start,
      before: context.text.slice(Math.max(0, start - CONTEXT_CHARS), start),
      after: context.text.slice(caret - 1, caret - 1 + CONTEXT_CHARS),
      restoreCaret: true,
    });
  }

  // ---------------------------------------------------------------------------
  // 5. Start-up: wait for the editor, then watch it.
  // ---------------------------------------------------------------------------
  function attachTo(found) {
    editor = found;
    overlay.attach();
    new MutationObserver(queueRefresh).observe(editor, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["aria-label", "transform", "x", "y", "width", "style"],
    });
    new ResizeObserver(queueRefresh).observe(editor);
    addEventListener("scroll", () => { overlay.closeCard(); queueRefresh(); }, true);
    addEventListener("resize", queueRefresh);
    queueRefresh();
    scheduleCheck(0);
  }

  BS.onSettingsChange(() => { if (isPaused()) { overlay.closeCard(); render(); } else scheduleCheck(0); });

  const started = Date.now();
  const startup = setInterval(async () => {
    if (!BS.extensionAlive()) { clearInterval(startup); return; }
    if (!editor) {
      const found = document.querySelector(EDITOR);
      if (found) attachTo(found);
    }
    watchTyping();
    if (!apiAvailable) apiAvailable = Boolean((await bridge("status", {}, 1000))?.api);

    const waited = Date.now() - started;
    if (apiAvailable && model.segments.length) { clearInterval(startup); return; }
    if (waited > 10_000 && editor && !isPaused()) {
      clearInterval(startup);
      if (!model.segments.length) {
        overlay.showNotice("Better Spellchecker can't read this document",
          "Google Docs isn't sharing its text with the extension. Try Tools → Accessibility → " +
          "Turn on screen reader support, then reload the page.");
      } else if (!apiAvailable) {
        overlay.showNotice("Underlines only",
          "Docs is showing its text but not allowing edits from extensions, so fixes must be typed by hand.");
      }
    }
  }, 500);
})();
