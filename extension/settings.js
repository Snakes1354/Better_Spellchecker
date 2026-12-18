// Settings shared by the background, the popup and the engine.
// (content.js keeps its own copy of the few defaults it needs.)

export const DEFAULT_SETTINGS = {
  spelling: true,               // red underlines
  grammar: true,                // blue underlines
  style: true,                  // green underlines
  oxford: true,                 // Harper's default; can be switched off in the popup
  autocorrect: true,            // obvious typos only
  hideNativeSpellcheck: true,   // hide Chrome's own red squiggles where we check
  pausedSites: [],              // hostnames where the extension does nothing
};

/** Load settings and personal words from Chrome's local (on-device) storage. */
export async function loadStored() {
  const { settings = {}, words = [] } = await chrome.storage.local.get(["settings", "words"]);
  return { settings: { ...DEFAULT_SETTINGS, ...settings }, words };
}

/** The subset of settings the engine understands. */
export function engineSettings(settings) {
  return {
    spelling: settings.spelling,
    grammar: settings.grammar,
    style: settings.style,
    rules: { OxfordComma: settings.oxford },
  };
}
