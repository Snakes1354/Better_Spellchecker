//! Behaviour tests for the engine: "given this sentence, do we flag that word?"

use super::*;

fn checker() -> Checker {
    Checker::default()
}

/// Rules that flagged each piece of underlined text, e.g. [("organize", "BritishIse")].
fn flagged(text: &str) -> Vec<(String, String)> {
    checker().check(text).into_iter().map(|i| (i.text, i.rule)).collect()
}

fn is_flagged(text: &str, word: &str) -> bool {
    flagged(text).iter().any(|(t, _)| t == word)
}

#[test]
fn flags_ize_words_and_suggests_ise() {
    let issues = checker().check("We will organize it and apologize.");
    let organise = issues.iter().find(|i| i.text == "organize").expect("organize flagged");
    assert_eq!(organise.rule, BRITISH_ISE_RULE);
    assert_eq!(organise.category, Category::Spelling);
    assert_eq!(organise.fixes[0].replacement, "organise");
    assert!(!organise.explanation.is_empty());
    assert!(issues.iter().any(|i| i.text == "apologize"));
}

#[test]
fn accepts_british_spellings() {
    let text = "I realised the colour of the centre was organised by the travelling theatre.";
    assert!(flagged(text).is_empty(), "unexpected: {:?}", flagged(text));
}

#[test]
fn flags_american_spellings() {
    for (sentence, word) in [
        ("The color is nice.", "color"),
        ("We analyzed it.", "analyzed"),
        ("I will organize it.", "organize"),
    ] {
        assert!(is_flagged(sentence, word), "{word} not flagged in {sentence:?}");
    }
}

#[test]
fn flags_common_mistakes() {
    assert!(is_flagged("I think teh cat is here.", "teh"));
    assert!(is_flagged("I think its a good idea.", "its"));
    assert!(is_flagged("This is an test.", "an"));
}

#[test]
fn one_issue_per_word() {
    // Harper flags "alot" with three rules; we show it once.
    let hits: Vec<_> = flagged("There is alot here.").into_iter().filter(|(t, _)| t == "alot").collect();
    assert_eq!(hits.len(), 1, "{hits:?}");
}

#[test]
fn personal_dictionary_stops_flagging() {
    let mut c = checker();
    let text = "Zorblax went to the shop.";
    assert!(c.check(text).iter().any(|i| i.text == "Zorblax"));
    c.add_word("Zorblax");
    assert!(!c.check(text).iter().any(|i| i.text == "Zorblax"));
    c.remove_word("Zorblax");
    assert!(c.check(text).iter().any(|i| i.text == "Zorblax"));
}

#[test]
fn personal_dictionary_overrides_ise_rule() {
    let mut c = checker();
    c.add_word("organize");
    assert!(!c.check("We organize things.").iter().any(|i| i.text == "organize"));
}

#[test]
fn categories_can_be_switched_off() {
    let mut c = checker();
    c.set_settings(Settings { spelling: false, ..Settings::default() });
    assert!(!c.check("The color is nice.").iter().any(|i| i.text == "color"));
}

#[test]
fn messages_use_british_spelling() {
    for issue in checker().check("i went home. this is bad. We organize things.") {
        // The -ise explanation names the American forms on purpose.
        let texts = if issue.rule == BRITISH_ISE_RULE { vec![&issue.message] } else { vec![&issue.message, &issue.explanation] };
        for text in texts {
            for us in ["capitalized", "capitalize", "organize", "recognized"] {
                assert!(!text.contains(us), "{us:?} in {text:?}");
            }
        }
    }
}

#[test]
fn positions_are_utf16() {
    // The emoji takes 2 UTF-16 units, so "teh" starts at 3, not 2.
    let issues = checker().check("😀 teh cat");
    let teh = issues.iter().find(|i| i.text == "teh").unwrap();
    assert_eq!((teh.start, teh.end), (3, 6));
}

#[test]
fn autocorrect_fixes_obvious_typos_only() {
    let mut c = checker();
    assert_eq!(c.autocorrect("teh").as_deref(), Some("the"));
    assert_eq!(c.autocorrect("Teh").as_deref(), Some("The"));
    assert_eq!(c.autocorrect("recieve").as_deref(), Some("receive"));
    assert_eq!(c.autocorrect("dont").as_deref(), Some("don't"));
    // Real words are never touched.
    for word in ["the", "cant", "wont", "were", "form", "organize"] {
        assert_eq!(c.autocorrect(word), None, "{word}");
    }
    // Personal dictionary words are never touched.
    c.add_word("teh");
    assert_eq!(c.autocorrect("teh"), None);
}

#[test]
fn every_autocorrect_entry_is_safe() {
    // Each typo must not be a real word, or the runtime guard silently disables it.
    // This test lists any that are dead so we can prune the table.
    let c = checker();
    let dead: Vec<&str> = autocorrect::TYPOS
        .iter()
        .filter(|(typo, _)| c.autocorrect(typo).is_none())
        .map(|(typo, _)| *typo)
        .collect();
    assert!(dead.is_empty(), "autocorrect entries blocked by the dictionary: {dead:?}");
}

#[test]
fn flags_wordy_phrases_as_style() {
    let issues = checker().check("In order to win, we basically trained daily.");
    let wordy = issues.iter().find(|i| i.text == "In order to").expect("in order to flagged");
    assert_eq!(wordy.category, Category::Style);
    assert_eq!(wordy.fixes[0].replacement, "To");
    let filler = issues.iter().find(|i| i.text.starts_with("basically")).expect("basically flagged");
    assert_eq!(filler.fixes[0].replacement, "");
}

#[test]
fn hedging_is_style() {
    let issues = checker().check("I would argue that it is fine.");
    assert!(issues.iter().any(|i| i.rule == "Hedging" && i.category == Category::Style));
}
