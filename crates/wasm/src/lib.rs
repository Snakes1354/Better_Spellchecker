//! Browser wrapper around the engine. JavaScript sees one class, `Checker`.
//!
//! Data crosses the boundary as JSON strings to keep this layer tiny:
//!   const checker = new Checker(settingsJson, wordsJson);
//!   const issues  = JSON.parse(checker.check("Some text"));

use bs_core::Settings;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct Checker {
    inner: bs_core::Checker,
}

#[wasm_bindgen]
impl Checker {
    /// `settings_json`: a Settings object as JSON, or "" for the defaults.
    /// `words_json`: a JSON array of personal-dictionary words, or "".
    #[wasm_bindgen(constructor)]
    pub fn new(settings_json: &str, words_json: &str) -> Checker {
        let settings: Settings = serde_json::from_str(settings_json).unwrap_or_default();
        let words: Vec<String> = serde_json::from_str(words_json).unwrap_or_default();
        Checker { inner: bs_core::Checker::new(settings, words) }
    }

    /// Returns a JSON array of issues. Positions are JavaScript string indices.
    pub fn check(&mut self, text: &str) -> String {
        serde_json::to_string(&self.inner.check(text)).unwrap_or_else(|_| "[]".into())
    }

    /// The autocorrected word, or `undefined` if the word should be left alone.
    pub fn autocorrect(&self, word: &str) -> Option<String> {
        self.inner.autocorrect(word)
    }

    #[wasm_bindgen(js_name = addWord)]
    pub fn add_word(&mut self, word: &str) {
        self.inner.add_word(word);
    }

    #[wasm_bindgen(js_name = removeWord)]
    pub fn remove_word(&mut self, word: &str) {
        self.inner.remove_word(word);
    }

    /// JSON array of the personal dictionary.
    pub fn words(&self) -> String {
        serde_json::to_string(&self.inner.user_words().collect::<Vec<_>>()).unwrap_or_else(|_| "[]".into())
    }

    /// Current settings as JSON.
    pub fn settings(&self) -> String {
        serde_json::to_string(self.inner.settings()).unwrap_or_default()
    }

    #[wasm_bindgen(js_name = setSettings)]
    pub fn set_settings(&mut self, settings_json: &str) {
        if let Ok(settings) = serde_json::from_str(settings_json) {
            self.inner.set_settings(settings);
        }
    }
}
