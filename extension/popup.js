// Toolbar popup: settings, pause per site, personal dictionary.
// Everything is saved with chrome.storage.local (on this computer only);
// the background and every open tab pick up changes automatically.

import { loadStored } from "./settings.js";

const $ = (id) => document.getElementById(id);
let { settings, words } = await loadStored();

const save = () => chrome.storage.local.set({ settings, words });

// ---- Pause on this site --------------------------------------------------
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let host = "";
try {
  const url = new URL(tab?.url ?? "");
  // Only real websites can be paused (not chrome:// or extension pages).
  if (url.protocol === "http:" || url.protocol === "https:") host = url.hostname;
} catch {}

function renderPause() {
  const paused = settings.pausedSites.includes(host);
  $("pause").textContent = paused ? "Resume on this site" : "Pause on this site";
  $("pause").classList.toggle("paused", paused);
  $("pause").disabled = !host;
  $("site").textContent = host || "Not available on this page";
}
$("pause").onclick = async () => {
  settings.pausedSites = settings.pausedSites.includes(host)
    ? settings.pausedSites.filter((h) => h !== host)
    : [...settings.pausedSites, host];
  renderPause();
  await save();
};

// ---- Checkboxes ------------------------------------------------------------
for (const box of document.querySelectorAll("[data-setting]")) {
  box.checked = settings[box.dataset.setting];
  box.onchange = () => { settings[box.dataset.setting] = box.checked; save(); };
}

// ---- Dictionary --------------------------------------------------------------
function renderWords() {
  const list = $("words");
  list.textContent = "";
  if (!words.length) list.innerHTML = '<li class="empty">No words yet. Click an underlined word and choose “Add to dictionary”.</li>';
  for (const word of [...words].sort((a, b) => a.localeCompare(b))) {
    const li = document.createElement("li");
    li.textContent = word;
    const remove = document.createElement("button");
    remove.textContent = "✕";
    remove.title = `Remove “${word}”`;
    remove.onclick = () => { words = words.filter((w) => w !== word); renderWords(); save(); };
    li.append(remove);
    list.append(li);
  }
}
$("add").onclick = () => {
  const word = $("new-word").value.trim();
  $("new-word").value = "";
  if (word && !words.includes(word)) { words = [...words, word]; renderWords(); save(); }
};
$("new-word").addEventListener("keydown", (e) => { if (e.key === "Enter") $("add").click(); });

// Keep in sync if a word is added from a page while the popup is open.
chrome.storage.onChanged.addListener((changes) => {
  if (changes.words) { words = changes.words.newValue ?? []; renderWords(); }
});

renderPause();
renderWords();
