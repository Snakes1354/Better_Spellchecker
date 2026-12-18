// Background service worker: a thin router.
//
// The engine lives in ONE hidden "offscreen" page (so every tab shares one
// copy of the dictionary). Chrome may stop this service worker when idle, but
// the offscreen page keeps running, so the engine stays warm.
//
// Content script ──{to:"engine"}──▶ here ──{to:"offscreen"}──▶ offscreen.js ──▶ engine worker

import { loadStored, engineSettings, DEFAULT_SETTINGS } from "./settings.js";

let creating = null;

async function offscreenExists() {
  const contexts = await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
  return contexts.length > 0;
}

/** Make sure the engine page exists and has the current settings and words. */
async function ensureEngine() {
  if (await offscreenExists()) return;
  creating ??= (async () => {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["WORKERS"],
      justification: "Runs the offline spelling engine in a background worker.",
    });
    await configureEngine();
  })().finally(() => (creating = null));
  await creating;
}

async function toEngine(type, payload) {
  const reply = await chrome.runtime.sendMessage({ to: "offscreen", type, payload });
  if (!reply?.ok) throw new Error(reply?.error ?? "engine did not reply");
  return reply.result;
}

async function configureEngine() {
  const { settings, words } = await loadStored();
  await toEngine("configure", { settings: engineSettings(settings), words });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.to !== "engine") return false;
  ensureEngine()
    .then(() => toEngine(message.type, message.payload))
    .then((result) => sendResponse({ ok: true, result }), (error) => sendResponse({ ok: false, error: String(error) }));
  return true; // reply asynchronously
});

// Settings or dictionary changed (popup, or "Add to dictionary" in a page).
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== "local" || !("settings" in changes || "words" in changes)) return;
  if (await offscreenExists()) configureEngine();
});

chrome.runtime.onInstalled.addListener(async () => {
  const { settings } = await chrome.storage.local.get("settings");
  if (!settings) await chrome.storage.local.set({ settings: DEFAULT_SETTINGS, words: [] });
});
