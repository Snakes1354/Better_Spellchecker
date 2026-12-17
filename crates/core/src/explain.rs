//! Plain-English "why" explanations, in British spelling.
//!
//! Harper has ~970 rules. We hand-write explanations for the mistakes people
//! make most often; every other rule falls back to Harper's own description
//! (converted to -ise spelling by the caller).

/// Our own rule key for the strict -ise check (not a Harper rule).
pub const BRITISH_ISE_RULE: &str = "BritishIse";
/// Our own rule key for other American → British spellings.
pub const BRITISH_SPELLING_RULE: &str = "BritishSpelling";
/// Our own rule key for wordy phrases.
pub const WORDINESS_RULE: &str = "Wordiness";

/// Hand-written explanation for a rule, if we have one.
pub fn explanation_for(rule: &str) -> Option<&'static str> {
    Some(match rule {
        BRITISH_ISE_RULE => {
            "You use British spelling with -ise endings, so words like organize, \
             realize and analyze are written organise, realise and analyse."
        }
        BRITISH_SPELLING_RULE => {
            "This is the American spelling. British English writes it differently, \
             for example mould, catalogue, cosy, cancelled and jewellery."
        }
        WORDINESS_RULE => {
            "Shorter phrasing says the same thing and is easier to read."
        }
        "SpellCheck" => {
            "This word isn't in the British English dictionary or your personal \
             word list. If it's a name or a word you use on purpose, add it to \
             your dictionary."
        }
        "The" => "This looks like a typing slip for \"the\".",
        "RepeatedWords" => "The same word appears twice in a row.",
        "AnA" => {
            "Use \"an\" before a vowel sound (an apple, an hour) and \"a\" before \
             a consonant sound (a test, a university)."
        }
        "ItsContraction" => {
            "\"It's\" means \"it is\" or \"it has\". \"Its\" (no apostrophe) means \
             \"belonging to it\", like \"the dog wagged its tail\"."
        }
        "PossessiveYour" | "YourPredicateAdjective" => {
            "\"You're\" means \"you are\". \"Your\" means \"belonging to you\"."
        }
        "TheirToTheyre" | "TheirToThere" | "ThereToTheir" | "There" | "ThereOwn" => {
            "\"Their\" means belonging to them, \"there\" is a place or \"there is\", \
             and \"they're\" means \"they are\"."
        }
        "ThenThan" | "ThatThan" => {
            "Use \"than\" to compare (bigger than) and \"then\" for time or order \
             (first this, then that)."
        }
        "ToLoseTooLoose" => "\"Lose\" means to misplace or not win; \"loose\" means not tight.",
        "ToTo" | "TooTo" | "ToTooIdioms" => {
            "\"Too\" means \"also\" or \"excessively\"; \"to\" is the preposition \
             (go to school)."
        }
        "SentenceCapitalization" => "A sentence should start with a capital letter.",
        "CapitalizePersonalPronouns" => "\"I\" is always written as a capital letter.",
        "Spaces" => "There is more than one space between these words.",
        "CommaFixes" => "Commas go straight after a word, followed by a single space.",
        "WrongApostrophe" => "This apostrophe is in the wrong place or isn't needed.",
        "UnclosedQuotes" => "A quotation mark has been opened but not closed.",
        "SplitWords" | "OpenCompounds" => {
            "These are normally written as separate words (for example \"a lot\")."
        }
        "EllipsisLength" => "An ellipsis has exactly three dots (…).",
        "PronounVerbAgreement" | "ThereIsAgreement" | "QuestionVerbAgreement" => {
            "The verb doesn't match its subject: use \"he is / they are\", \
             \"she doesn't / they don't\"."
        }
        "SubjectPronoun" | "SubjectAndObjectPronoun" | "CompoundSubjectI" => {
            "Use \"I/he/she/we/they\" for the person doing the action and \
             \"me/him/her/us/them\" for the person it's done to."
        }
        "LongSentences" => {
            "Very long sentences are hard to follow. Consider splitting this into \
             two or more sentences."
        }
        "FillerWords" => "This word adds little meaning; the sentence is stronger without it.",
        "Hedging" => {
            "Hedging phrases make your writing sound unsure. Cutting them usually \
             makes the point clearer."
        }
        "OxfordComma" => {
            "This rule asks for a comma before \"and\"/\"or\" at the end of a list \
             of three or more (the Oxford comma)."
        }
        "VeryUnique" => "\"Unique\" already means one of a kind, so it doesn't need \"very\".",
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use harper_core::linting::LintGroup;
    use harper_core::spell::FstDictionary;
    use harper_core::Dialect;

    /// Guards against typos in the rule names above, and against Harper
    /// renaming a rule in a future update.
    #[test]
    fn every_explained_rule_exists_in_harper() {
        let group = LintGroup::new_curated(FstDictionary::curated(), Dialect::British);
        let keys: Vec<&str> = group.iter_keys().collect();
        let explained = [
            "SpellCheck", "The", "RepeatedWords", "AnA", "ItsContraction", "PossessiveYour",
            "YourPredicateAdjective", "TheirToTheyre", "TheirToThere", "ThereToTheir", "There",
            "ThereOwn", "ThenThan", "ThatThan", "ToLoseTooLoose", "ToTo", "TooTo", "ToTooIdioms",
            "SentenceCapitalization", "CapitalizePersonalPronouns", "Spaces", "CommaFixes",
            "WrongApostrophe", "UnclosedQuotes", "SplitWords", "OpenCompounds", "EllipsisLength",
            "PronounVerbAgreement", "ThereIsAgreement", "QuestionVerbAgreement", "SubjectPronoun",
            "SubjectAndObjectPronoun", "CompoundSubjectI", "LongSentences", "FillerWords",
            "Hedging", "OxfordComma", "VeryUnique",
        ];
        for rule in explained {
            assert!(keys.contains(&rule), "Harper has no rule called {rule}");
            assert!(explanation_for(rule).is_some());
        }
    }
}
