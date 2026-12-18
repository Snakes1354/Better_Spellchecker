// The engine itself, in a worker thread. Built from crates/wasm.

import init, { Checker } from "./engine/bs_wasm.js";

const ready = init(); // loads engine/bs_wasm_bg.wasm from inside the extension
let checker = null;
let words = new Set();

const handlers = {
  /** Apply settings and the personal word list (creates the engine the first time). */
  configure({ settings, words: newWords }) {
    if (!checker) {
      checker = new Checker(JSON.stringify(settings), JSON.stringify(newWords));
      words = new Set(newWords);
      return;
    }
    checker.setSettings(JSON.stringify(settings));
    const next = new Set(newWords);
    for (const w of words) if (!next.has(w)) checker.removeWord(w);
    for (const w of next) if (!words.has(w)) checker.addWord(w);
    words = next;
  },
  check({ text }) {
    return JSON.parse(checker.check(text));
  },
  autocorrect({ word }) {
    return checker.autocorrect(word) ?? null;
  },
};

self.onmessage = async ({ data: { id, type, payload } }) => {
  try {
    await ready;
    if (!checker && type !== "configure") throw new Error("engine not configured yet");
    self.postMessage({ id, result: handlers[type](payload) });
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
