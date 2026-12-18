// Google Docs bridge. Runs inside Docs' own page ("main world"), before Docs loads.
//
// OPTION A (chosen by the owner, see docs/ARCHITECTURE.md §3):
// Docs only exposes its text to extensions on Google's private allowlist. Like
// Harper's extension, we set Docs' flag to the ID of an extension on that list,
// so Docs (a) draws a hidden text layer we can measure for underlines and
// (b) offers `_docs_annotate_getAnnotatedText`, used here to apply fixes.
// Google doesn't sanction this and can break it at any time; docs.js then
// falls back (see there). Technique learned from Harper (Apache-2.0).
//
// This script only talks to docs.js (the extension's script in the same tab)
// through DOM events. It has no network code.

(() => {
  "use strict";

  // An extension ID that Docs recognises (the same one Harper uses).
  const ALLOWLISTED_EXTENSION_ID = "hokifickgkhplphjiodbggjmoafhignh";
  try { window._docs_annotate_canvas_by_ext = ALLOWLISTED_EXTENSION_ID; } catch {}

  const REQUEST = "better-spellchecker:docs-request";
  const RESPONSE = "better-spellchecker:docs-response";
  const TEXT_INPUT_IFRAME = ".docs-texteventtarget-iframe";

  async function annotated() {
    if (typeof window._docs_annotate_getAnnotatedText !== "function") return null;
    try {
      const api = await window._docs_annotate_getAnnotatedText(window._docs_annotate_canvas_by_ext);
      return api && typeof api.getText === "function" && typeof api.setSelection === "function" ? api : null;
    } catch {
      return null;
    }
  }

  // Docs' raw text starts with a control character and ends with "\n".
  const leading = (raw) => (raw.startsWith("\u0003") ? 1 : 0);
  function normalise(raw) {
    const body = raw.slice(leading(raw));
    return (body.endsWith("\n") ? body.slice(0, -1) : body).replace(/\u00a0/g, " ");
  }

  function selectionOf(api, raw) {
    const selection = api.getSelection?.()?.[0];
    if (!selection) return null;
    for (const [a, b] of [["anchor", "focus"], ["base", "extent"], ["start", "end"]]) {
      if (Number.isFinite(selection[a]) && Number.isFinite(selection[b])) {
        return { start: selection[a] - leading(raw), end: selection[b] - leading(raw) };
      }
    }
    return null;
  }

  /** How many characters of `a` and `b` agree, reading outward from the join. */
  function sharedSuffix(a, b) { let n = 0; while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++; return n; }
  function sharedPrefix(a, b) { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; }

  /**
   * Find `expected` in the document using the words around it, because the
   * position docs.js knows comes from what's on screen, not the whole document.
   */
  function locate(text, { expected, before, after, start }) {
    if (Number.isInteger(start) && text.slice(start, start + expected.length) === expected) return start;
    let best = -1, bestScore = -Infinity;
    for (let i = text.indexOf(expected); i >= 0; i = text.indexOf(expected, i + 1)) {
      const score = sharedSuffix(text.slice(Math.max(0, i - before.length), i), before)
        + sharedPrefix(text.slice(i + expected.length, i + expected.length + after.length), after);
      if (score > bestScore) { best = i; bestScore = score; }
    }
    return best;
  }

  /** Put `replacement` in place of the text at [start, end) the way a paste would. */
  async function pasteOver(api, raw, start, end, replacement) {
    const target = document.querySelector(TEXT_INPUT_IFRAME)?.contentDocument
      ?.querySelector('[contenteditable="true"]');
    if (!target) return false;
    target.focus();
    api.setSelection(start + leading(raw), end + leading(raw));
    const data = new DataTransfer();
    data.setData("text/plain", replacement);
    target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, cancelable: true, bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    const after = normalise((await annotated())?.getText() ?? "");
    const before = normalise(raw);
    return after === before.slice(0, start) + replacement + before.slice(end);
  }

  const handlers = {
    /** Is the direct-access interface available? */
    async status() {
      return { api: Boolean(await annotated()) };
    },

    /** Whole document text and caret position (used for autocorrect). */
    async context() {
      const api = await annotated();
      if (!api) return null;
      const raw = api.getText();
      return { text: normalise(raw), selection: selectionOf(api, raw) };
    },

    /** Replace one occurrence of `expected` (found by its surroundings). */
    async replace(request) {
      const api = await annotated();
      if (!api) return { applied: false };
      const raw = api.getText();
      const text = normalise(raw);
      const start = locate(text, request);
      if (start < 0) return { applied: false };
      const caret = selectionOf(api, raw);
      const applied = await pasteOver(api, raw, start, start + request.expected.length, request.replacement);
      // Put the caret back where you were typing (adjusted for the change).
      if (applied && request.restoreCaret && caret) {
        const delta = request.replacement.length - request.expected.length;
        const position = caret.end > start ? caret.end + delta : caret.end;
        const fresh = await annotated();
        fresh?.setSelection(position + leading(fresh.getText()), position + leading(fresh.getText()));
      }
      return { applied };
    },
  };

  document.addEventListener(REQUEST, async (event) => {
    let request;
    try { request = JSON.parse(event.detail); } catch { return; }
    let result = null, ok = true;
    try { result = await handlers[request.type]?.(request); } catch { ok = false; }
    document.dispatchEvent(new CustomEvent(RESPONSE, { detail: JSON.stringify({ id: request.id, ok, result }) }));
  });
})();
