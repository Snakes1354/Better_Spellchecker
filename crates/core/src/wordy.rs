//! Wordy phrases → shorter equivalents (a "Style & clarity" rule).
//!
//! Harper doesn't flag these. Each entry is a phrase that can almost always be
//! shortened without changing the meaning. Kept short and conservative:
//! style suggestions that are wrong half the time just get ignored.

/// (wordy phrase, shorter version). Lowercase; matched as whole words.
pub const PHRASES: &[(&str, &str)] = &[
    ("in order to", "to"),
    ("due to the fact that", "because"),
    ("owing to the fact that", "because"),
    ("in spite of the fact that", "although"),
    ("despite the fact that", "although"),
    ("at this point in time", "now"),
    ("at the present time", "now"),
    ("in the event that", "if"),
    ("for the purpose of", "to"),
    ("with regard to", "about"),
    ("in regard to", "about"),
    ("with reference to", "about"),
    ("in the near future", "soon"),
    ("a large number of", "many"),
    ("the majority of", "most"),
    ("on a daily basis", "daily"),
    ("on a regular basis", "regularly"),
    ("in close proximity to", "near"),
    ("has the ability to", "can"),
    ("is able to", "can"),
    ("prior to", "before"),
    ("each and every", "every"),
    ("basically", ""),
];

/// Find wordy phrases in `text` (as chars). Returns (start, end, shorter).
pub fn find(text: &[char]) -> Vec<(usize, usize, &'static str)> {
    let lower: Vec<char> = text.iter().map(|c| c.to_lowercase().next().unwrap_or(*c)).collect();
    let mut found = Vec::new();

    for (phrase, shorter) in PHRASES {
        let needle: Vec<char> = phrase.chars().collect();
        let mut i = 0;
        while i + needle.len() <= lower.len() {
            let end = i + needle.len();
            let boundary_before = i == 0 || !lower[i - 1].is_alphanumeric();
            let boundary_after = end == lower.len() || !lower[end].is_alphanumeric();
            if boundary_before && boundary_after && lower[i..end] == needle[..] {
                found.push((i, end, *shorter));
                i = end;
            } else {
                i += 1;
            }
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn chars(s: &str) -> Vec<char> {
        s.chars().collect()
    }

    #[test]
    fn finds_whole_phrases_only() {
        assert_eq!(find(&chars("In order to win")), vec![(0, 11, "to")]);
        assert!(find(&chars("the reorder tool")).is_empty());
        assert!(find(&chars("Basically")).len() == 1);
    }
}
