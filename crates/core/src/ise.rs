//! Strict British "-ise" spelling.
//!
//! Harper's British mode accepts both "organise" and "organize". The owner wants
//! -ise enforced, so this module:
//!   1. finds -ize / -yze words ("organize", "realized", "analyzing"),
//!   2. works out the -ise form ("organise", "realised", "analysing"),
//!   3. only flags the word if that -ise form is a real dictionary word.
//!
//! Step 3 is what keeps us safe: "size" → "sise" isn't a word, so "size",
//! "capsize" etc. are never flagged. A short exceptions list covers the few
//! cases where the -ise form IS a real but *different* word ("prize" → "prise").

use harper_core::spell::Dictionary;

/// Endings we convert, longest first so "izations" wins over "ize".
const ENDINGS: &[(&str, &str)] = &[
    ("izations", "isations"),
    ("ization", "isation"),
    ("izingly", "isingly"),
    ("izers", "isers"),
    ("izer", "iser"),
    ("izing", "ising"),
    ("izes", "ises"),
    ("ized", "ised"),
    ("ize", "ise"),
    ("yzers", "ysers"),
    ("yzer", "yser"),
    ("yzing", "ysing"),
    ("yzes", "yses"),
    ("yzed", "ysed"),
    ("yze", "yse"),
];

/// Words that are correct with "z" in British English too.
/// Matched against the word's "-ize" base, e.g. "prizes" → base "prize".
const Z_IS_CORRECT: &[&str] = &[
    "size",   // also resize, oversize, downsize, capsize… (all end in "size")
    "seize",
    "prize",  // "prise" is a different word (to prise open)
    "maize",
    "baize",
    "assize",
];

/// If `word` is an -ize/-yze spelling with a real -ise equivalent, return the
/// -ise spelling with the same capitalisation. Otherwise `None`.
pub fn ise_form(word: &str, dict: &impl Dictionary) -> Option<String> {
    let lower = word.to_lowercase();
    let (ending, replacement) = ENDINGS.iter().find(|(end, _)| lower.ends_with(end))?;

    let stem = &lower[..lower.len() - ending.len()];
    if stem.is_empty() {
        return None;
    }

    // Rebuild the "-ize"/"-yze" base form to compare against the exceptions.
    let base = format!("{stem}{}", if ending.starts_with('y') { "yze" } else { "ize" });
    if Z_IS_CORRECT.iter().any(|ok| base.ends_with(ok)) {
        return None;
    }

    let candidate = format!("{stem}{replacement}");
    if !dict.contains_word_str(&candidate) {
        return None;
    }

    Some(match_case(word, &candidate))
}

/// Rewrites any -ize words inside a sentence of help text, so that messages
/// borrowed from Harper ("should be capitalized") read in British spelling.
pub fn britishise_text(text: &str, dict: &impl Dictionary) -> String {
    let mut out = String::with_capacity(text.len());
    let mut word = String::new();

    let flush = |word: &mut String, out: &mut String| {
        if !word.is_empty() {
            match ise_form(word, dict) {
                Some(fixed) => out.push_str(&fixed),
                None => out.push_str(word),
            }
            word.clear();
        }
    };

    for ch in text.chars() {
        if ch.is_alphabetic() {
            word.push(ch);
        } else {
            flush(&mut word, &mut out);
            out.push(ch);
        }
    }
    flush(&mut word, &mut out);
    out
}

/// Copy the capitalisation pattern of `template` onto `word`
/// ("Organize" + "organise" → "Organise", "ORGANIZE" → "ORGANISE").
pub fn match_case(template: &str, word: &str) -> String {
    let letters: Vec<char> = template.chars().filter(|c| c.is_alphabetic()).collect();
    let all_upper = letters.len() > 1 && letters.iter().all(|c| c.is_uppercase());
    let first_upper = letters.first().is_some_and(|c| c.is_uppercase());

    if all_upper {
        word.to_uppercase()
    } else if first_upper {
        let mut chars = word.chars();
        match chars.next() {
            Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
            None => String::new(),
        }
    } else {
        word.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harper_core::spell::FstDictionary;

    fn dict() -> std::sync::Arc<FstDictionary> {
        FstDictionary::curated()
    }

    #[test]
    fn converts_common_ize_words() {
        let d = dict();
        assert_eq!(ise_form("organize", d.as_ref()).as_deref(), Some("organise"));
        assert_eq!(ise_form("Realized", d.as_ref()).as_deref(), Some("Realised"));
        assert_eq!(ise_form("analyzing", d.as_ref()).as_deref(), Some("analysing"));
        assert_eq!(ise_form("organization", d.as_ref()).as_deref(), Some("organisation"));
        assert_eq!(ise_form("APOLOGIZE", d.as_ref()).as_deref(), Some("APOLOGISE"));
    }

    #[test]
    fn leaves_real_z_words_alone() {
        let d = dict();
        for w in ["size", "resized", "capsize", "seize", "prize", "prizes", "maize", "citizen", "bronze", "zebra"] {
            assert_eq!(ise_form(w, d.as_ref()), None, "{w} should not be changed");
        }
    }

    #[test]
    fn leaves_ise_words_alone() {
        let d = dict();
        for w in ["organise", "realised", "analyse", "exercise", "advertise", "surprise"] {
            assert_eq!(ise_form(w, d.as_ref()), None, "{w} should not be changed");
        }
    }

    #[test]
    fn britishises_help_text() {
        let d = dict();
        assert_eq!(
            britishise_text("This word should be capitalized.", d.as_ref()),
            "This word should be capitalised."
        );
    }
}
