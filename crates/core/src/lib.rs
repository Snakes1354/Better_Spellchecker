//! # Better Spellchecker — core engine
//!
//! One engine shared by every front end (browser test page, Chrome extension,
//! Windows app). It wraps Harper's rules and adds:
//!   * strict British -ise spelling (`ise` module),
//!   * a plain-English "why" for every suggestion (`explain` module),
//!   * a personal word list,
//!   * conservative autocorrect (`autocorrect` module),
//!   * results in a simple, front-end-friendly shape (`Issue`).
//!
//! Everything runs locally. There is no network code anywhere in this crate.

pub mod autocorrect;
pub mod explain;
pub mod ise;
pub mod us_uk;
pub mod wordy;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use harper_core::linting::{Lint, LintGroup, LintKind, Suggestion};
use harper_core::parsers::PlainEnglish;
use harper_core::spell::{Dictionary, FstDictionary, MergedDictionary, MutableDictionary};
use harper_core::{Dialect, DictWordMetadata, Document, Span, TokenKind};
use serde::{Deserialize, Serialize};

use explain::{BRITISH_ISE_RULE, BRITISH_SPELLING_RULE, WORDINESS_RULE};

/// The three groups of checks from the spec. Each can be switched on or off.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Category {
    /// Red underline: misspellings, typos, American spellings.
    Spelling,
    /// Blue underline: grammar and punctuation.
    Grammar,
    /// Green underline: wordiness, clarity, readability.
    Style,
}

impl Category {
    /// Which group a rule's issues belong to.
    fn of(rule: &str, kind: LintKind) -> Self {
        // A few Harper rules are about style but are filed under other kinds.
        match rule {
            "Hedging" | "FillerWords" | "LongSentences" | "BoringWords" | "SpelledNumbers" => Category::Style,
            _ => Self::from_lint_kind(kind),
        }
    }

    /// Sort Harper's ~20 kinds of mistake into our three groups.
    fn from_lint_kind(kind: LintKind) -> Self {
        match kind {
            LintKind::Spelling | LintKind::Typo => Category::Spelling,
            LintKind::Style
            | LintKind::Readability
            | LintKind::Enhancement
            | LintKind::Redundancy
            | LintKind::WordChoice => Category::Style,
            _ => Category::Grammar,
        }
    }
}

/// User settings. Defaults match the confirmed spec (all three groups on).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub spelling: bool,
    pub grammar: bool,
    pub style: bool,
    /// Turn individual rules on/off by name, e.g. {"OxfordComma": false}.
    pub rules: BTreeMap<String, bool>,
}

impl Default for Settings {
    fn default() -> Self {
        Self { spelling: true, grammar: true, style: true, rules: BTreeMap::new() }
    }
}

/// One suggested fix: the text that should replace the underlined span.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Fix {
    /// What to show on the button, e.g. "colour" or "(remove)".
    pub label: String,
    /// The exact text that replaces the underlined span.
    pub replacement: String,
}

/// One problem found in the text.
#[derive(Debug, Clone, Serialize)]
pub struct Issue {
    /// Start/end of the underline in UTF-16 units: the unit JavaScript and
    /// Windows both use for string positions, so front ends can use them directly.
    pub start: usize,
    pub end: usize,
    /// The underlined text.
    pub text: String,
    pub category: Category,
    /// Rule name, e.g. "SpellCheck" or "BritishIse". Used to turn rules off.
    pub rule: String,
    /// Short message about this exact mistake.
    pub message: String,
    /// The general "why" behind the rule.
    pub explanation: String,
    /// Best fix first. May be empty (e.g. "this sentence is long").
    pub fixes: Vec<Fix>,
}

/// The checking engine. Create one and keep it: building it takes a moment
/// (loading dictionaries), checking afterwards is fast.
pub struct Checker {
    /// Harper's built-in dictionary (shared, read-only).
    base: Arc<FstDictionary>,
    /// Base dictionary + personal words, used for every check.
    dict: Arc<MergedDictionary>,
    /// Harper's ~970 rules.
    rules: LintGroup,
    /// Personal word list, as typed by the user.
    user_words: BTreeSet<String>,
    settings: Settings,
    /// Cached Harper rule descriptions (already converted to -ise spelling).
    descriptions: BTreeMap<String, String>,
}

impl Checker {
    pub fn new(settings: Settings, user_words: impl IntoIterator<Item = String>) -> Self {
        let base = FstDictionary::curated();
        let user_words: BTreeSet<String> =
            user_words.into_iter().map(|w| w.trim().to_string()).filter(|w| !w.is_empty()).collect();
        let dict = Self::build_dictionary(&base, &user_words);
        let rules = Self::build_rules(&dict, &settings);

        let descriptions = rules
            .all_descriptions()
            .into_iter()
            .map(|(rule, text)| (rule.to_string(), ise::britishise_text(text, base.as_ref())))
            .collect();

        Self { base, dict, rules, user_words, settings, descriptions }
    }

    /// Check a piece of text and return every issue, in order of position.
    pub fn check(&mut self, text: &str) -> Vec<Issue> {
        let document = Document::new(text, &PlainEnglish, self.dict.as_ref());
        let source = document.get_source();

        // Harper's rules, grouped by rule name, plus our -ise rule.
        let mut by_rule: BTreeMap<String, Vec<Lint>> = self.rules.organized_lints(&document);
        if self.settings.spelling {
            let (ise, spelling) = self.british_lints(&document);
            if self.rule_enabled(BRITISH_ISE_RULE) {
                by_rule.insert(BRITISH_ISE_RULE.to_string(), ise);
            }
            if self.rule_enabled(BRITISH_SPELLING_RULE) {
                by_rule.insert(BRITISH_SPELLING_RULE.to_string(), spelling);
            }
        }

        if self.settings.style && self.rule_enabled(WORDINESS_RULE) {
            by_rule.insert(WORDINESS_RULE.to_string(), Self::wordy_lints(source));
        }

        // Several rules can flag the same word ("alot" is caught three times).
        // Keep only the most important one per stretch of text.
        harper_core::remove_overlaps_map(&mut by_rule);

        let utf16 = Utf16Index::new(source);
        let mut issues: Vec<Issue> = by_rule
            .into_iter()
            .flat_map(|(rule, lints)| lints.into_iter().map(move |lint| (rule.clone(), lint)))
            .filter_map(|(rule, lint)| self.to_issue(&rule, &lint, source, &utf16))
            .collect();

        issues.sort_by_key(|issue| (issue.start, issue.end));
        issues
    }

    /// If `word` is a near-certain typo, return the corrected word (same
    /// capitalisation). Never changes real words or personal-dictionary words.
    pub fn autocorrect(&self, word: &str) -> Option<String> {
        let fix = autocorrect::lookup(word)?;
        // Safety net: the typed word must NOT be a known word…
        if self.dict.contains_exact_word_str(word) || self.dict.contains_word_str(&word.to_lowercase())
            || self.is_user_word(word)
        {
            return None;
        }
        // …and every word of the fix must be (handles "a lot", "don't").
        if !fix.split(' ').all(|part| self.dict.contains_word_str(part)) {
            return None;
        }
        Some(ise::match_case(word, fix))
    }

    // ----- personal dictionary -------------------------------------------------

    pub fn add_word(&mut self, word: &str) {
        let word = word.trim();
        if !word.is_empty() && self.user_words.insert(word.to_string()) {
            self.rebuild();
        }
    }

    pub fn remove_word(&mut self, word: &str) {
        if self.user_words.remove(word.trim()) {
            self.rebuild();
        }
    }

    pub fn user_words(&self) -> impl Iterator<Item = &str> {
        self.user_words.iter().map(String::as_str)
    }

    // ----- settings ------------------------------------------------------------

    pub fn settings(&self) -> &Settings {
        &self.settings
    }

    pub fn set_settings(&mut self, settings: Settings) {
        self.settings = settings;
        self.rebuild();
    }

    // ----- internals -----------------------------------------------------------

    fn build_dictionary(base: &Arc<FstDictionary>, user_words: &BTreeSet<String>) -> Arc<MergedDictionary> {
        let mut personal = MutableDictionary::new();
        for word in user_words {
            personal.append_word_str(word, DictWordMetadata::default());
            // Also accept the lowercase form, so "Unity" also covers "unity's" sentence starts etc.
            personal.append_word_str(&word.to_lowercase(), DictWordMetadata::default());
        }
        let mut merged = MergedDictionary::new();
        merged.add_dictionary(base.clone());
        merged.add_dictionary(Arc::new(personal));
        Arc::new(merged)
    }

    fn build_rules(dict: &Arc<MergedDictionary>, settings: &Settings) -> LintGroup {
        let mut rules = LintGroup::new_curated(dict.clone(), Dialect::British);
        for (rule, on) in &settings.rules {
            rules.config.set_rule_enabled(rule, *on);
        }
        rules
    }

    /// Re-create the dictionary and rules after the word list or settings change.
    fn rebuild(&mut self) {
        self.dict = Self::build_dictionary(&self.base, &self.user_words);
        self.rules = Self::build_rules(&self.dict, &self.settings);
    }

    fn rule_enabled(&self, rule: &str) -> bool {
        self.settings.rules.get(rule).copied().unwrap_or(true)
    }

    fn category_enabled(&self, category: Category) -> bool {
        match category {
            Category::Spelling => self.settings.spelling,
            Category::Grammar => self.settings.grammar,
            Category::Style => self.settings.style,
        }
    }

    fn is_user_word(&self, word: &str) -> bool {
        self.user_words.contains(word) || self.user_words.iter().any(|w| w.eq_ignore_ascii_case(word))
    }

    /// Our British rules: strict -ise ("organize" → "organise") and the
    /// American spellings Harper misses ("mold" → "mould"). Returns (ise, other).
    fn british_lints(&self, document: &Document) -> (Vec<Lint>, Vec<Lint>) {
        let source = document.get_source();
        let (mut ise_lints, mut other_lints) = (Vec::new(), Vec::new());

        for token in document.tokens().filter(|t| matches!(t.kind, TokenKind::Word(_))) {
            let word = token.get_str(source);
            if self.is_user_word(&word) {
                continue;
            }
            let (fixed, list) = if let Some(fixed) = ise::ise_form(&word, self.base.as_ref()) {
                (fixed, &mut ise_lints)
            } else if let Some(fixed) = us_uk::british_form(&word, self.base.as_ref()) {
                (fixed, &mut other_lints)
            } else {
                continue;
            };
            list.push(Lint {
                span: Span::new(token.span.start, token.span.end),
                lint_kind: LintKind::Spelling,
                suggestions: vec![Suggestion::ReplaceWith(fixed.chars().collect())],
                message: format!("British spelling: \u{201c}{fixed}\u{201d}."),
                // Lower number = more important. Beats Harper's general spell
                // check when both flag the same word, so our British fix is shown.
                priority: 1,
            });
        }
        (ise_lints, other_lints)
    }

    /// Our wordiness rule: "in order to" → "to".
    fn wordy_lints(source: &[char]) -> Vec<Lint> {
        wordy::find(source)
            .into_iter()
            .map(|(start, mut end, shorter)| {
                let original: String = source[start..end].iter().collect();
                let (suggestion, message) = if shorter.is_empty() {
                    // Removing a word: take the following space with it.
                    if source.get(end) == Some(&' ') {
                        end += 1;
                    }
                    (Suggestion::Remove, format!("\u{201c}{}\u{201d} can usually be cut.", original.trim()))
                } else {
                    let short = ise::match_case(&original, shorter);
                    (
                        Suggestion::ReplaceWith(short.chars().collect()),
                        format!("\u{201c}{original}\u{201d} can be shortened to \u{201c}{short}\u{201d}."),
                    )
                };
                Lint {
                    span: Span::new(start, end),
                    lint_kind: LintKind::Style,
                    suggestions: vec![suggestion],
                    message,
                    priority: 127,
                }
            })
            .collect()
    }

    /// Turn a Harper lint into our `Issue`, applying the category switches.
    fn to_issue(&self, rule: &str, lint: &Lint, source: &[char], utf16: &Utf16Index) -> Option<Issue> {
        let category = Category::of(rule, lint.lint_kind);
        if !self.category_enabled(category) {
            return None;
        }

        let text: String = lint.get_str(source);
        let explanation = match explain::explanation_for(rule) {
            Some(text) => text.to_string(),
            None => self.descriptions.get(rule).cloned().unwrap_or_default(),
        };

        let mut fixes: Vec<Fix> = Vec::new();
        for suggestion in &lint.suggestions {
            let fix = match suggestion {
                Suggestion::ReplaceWith(chars) => {
                    let replacement: String = chars.iter().collect();
                    let label = if replacement.trim().is_empty() { "(remove)".into() } else { replacement.trim().to_string() };
                    Fix { label, replacement }
                }
                Suggestion::InsertAfter(chars) => {
                    let added: String = chars.iter().collect();
                    Fix { label: format!("{text}{added}").trim().to_string(), replacement: format!("{text}{added}") }
                }
                Suggestion::Remove => Fix { label: "(remove)".into(), replacement: String::new() },
            };
            if !fixes.iter().any(|f| f.replacement == fix.replacement) {
                fixes.push(fix);
            }
        }
        fixes.truncate(5);

        Some(Issue {
            start: utf16.at(lint.span.start),
            end: utf16.at(lint.span.end),
            text,
            category,
            rule: rule.to_string(),
            message: ise::britishise_text(&lint.message, self.base.as_ref()),
            explanation,
            fixes,
        })
    }
}

impl Default for Checker {
    fn default() -> Self {
        Self::new(Settings::default(), Vec::new())
    }
}

/// Converts Harper's positions (counted in characters) into UTF-16 positions
/// (what JavaScript and Windows use). They differ for emoji and some symbols.
struct Utf16Index(Vec<usize>);

impl Utf16Index {
    fn new(source: &[char]) -> Self {
        let mut offsets = Vec::with_capacity(source.len() + 1);
        let mut position = 0;
        offsets.push(0);
        for ch in source {
            position += ch.len_utf16();
            offsets.push(position);
        }
        Self(offsets)
    }

    fn at(&self, char_index: usize) -> usize {
        self.0[char_index.min(self.0.len() - 1)]
    }
}

#[cfg(test)]
mod tests;
