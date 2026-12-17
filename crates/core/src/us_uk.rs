//! American → British spellings that Harper's British mode lets through.
//!
//! Harper already catches most (color, center, traveled, defense…). These are
//! the gaps found by testing. Only words whose American form is wrong in
//! British English *whatever the meaning* belong here. Context-dependent
//! words ("tire", "curb", "practice/practise", "license/licence") are left out
//! on purpose to avoid false alarms.

use harper_core::spell::Dictionary;

use crate::ise::match_case;

/// (American, British). Lowercase.
const WORDS: &[(&str, &str)] = &[
    ("mold", "mould"), ("molds", "moulds"), ("molded", "moulded"), ("molding", "moulding"),
    ("moldy", "mouldy"), ("catalog", "catalogue"), ("catalogs", "catalogues"),
    ("cozy", "cosy"), ("cozier", "cosier"), ("coziest", "cosiest"), ("coziness", "cosiness"),
    ("plow", "plough"), ("plows", "ploughs"), ("plowed", "ploughed"), ("plowing", "ploughing"),
    ("maneuver", "manoeuvre"), ("maneuvers", "manoeuvres"), ("maneuvered", "manoeuvred"),
    ("maneuvering", "manoeuvring"), ("jewelry", "jewellery"), ("mom", "mum"), ("moms", "mums"),
    ("ax", "axe"), ("pajamas", "pyjamas"), ("mustache", "moustache"), ("omelet", "omelette"),
    ("omelets", "omelettes"),
    ("smolder", "smoulder"), ("smoldering", "smouldering"), ("woolen", "woollen"),
    ("marvelous", "marvellous"), ("enrollment", "enrolment"), ("installment", "instalment"),
    ("skillful", "skilful"), ("willful", "wilful"), ("fulfillment", "fulfilment"),
    ("sulfur", "sulphur"), ("artifact", "artefact"), ("artifacts", "artefacts"),
];

/// Words that look like American single-l forms but are real, different words.
const L_EXCEPTIONS: &[&str] = &["paled", "paling", "paler"];

/// British spelling for `word`, if it is an American spelling we know about.
pub fn british_form(word: &str, dict: &impl Dictionary) -> Option<String> {
    let lower = word.to_lowercase();

    if let Some((_, uk)) = WORDS.iter().find(|(us, uk)| *us == lower && us != uk) {
        return Some(match_case(word, uk));
    }

    doubled_l(&lower, dict).map(|uk| match_case(word, &uk))
}

/// British English doubles the final "l" before -ed/-ing/-er after a single
/// vowel: canceled → cancelled, modeling → modelling, dialed → dialled.
/// Only applied when the doubled form is a real dictionary word.
fn doubled_l(lower: &str, dict: &impl Dictionary) -> Option<String> {
    if L_EXCEPTIONS.contains(&lower) {
        return None;
    }
    const ENDINGS: &[&str] = &["eled", "eling", "eler", "elers", "aled", "aling"];
    let ending = ENDINGS.iter().find(|end| lower.ends_with(*end))?;

    // Split "canceled" into "cance" + "led", then build "cance" + "l" + "led".
    let split_at = lower.len() - ending.len() + 2; // keep the vowel and the "l"
    let (head, tail) = lower.split_at(split_at);
    if head.len() < 4 {
        return None; // too short to be one of these words safely
    }
    let candidate = format!("{head}l{}", &tail);
    (dict.contains_exact_word_str(&candidate)).then_some(candidate)
}

#[cfg(test)]
mod tests {
    use super::*;
    use harper_core::spell::FstDictionary;

    #[test]
    fn known_words() {
        let d = FstDictionary::curated();
        assert_eq!(british_form("mold", d.as_ref()).as_deref(), Some("mould"));
        assert_eq!(british_form("Jewelry", d.as_ref()).as_deref(), Some("Jewellery"));
        assert_eq!(british_form("program", d.as_ref()), None);
    }

    #[test]
    fn doubles_l() {
        let d = FstDictionary::curated();
        assert_eq!(british_form("canceled", d.as_ref()).as_deref(), Some("cancelled"));
        assert_eq!(british_form("modeling", d.as_ref()).as_deref(), Some("modelling"));
        assert_eq!(british_form("labeled", d.as_ref()).as_deref(), Some("labelled"));
    }

    #[test]
    fn leaves_real_words_alone() {
        let d = FstDictionary::curated();
        for w in ["feeling", "healing", "dealing", "sailed", "filed", "smiled", "paled", "wheeled", "cancelled"] {
            assert_eq!(british_form(w, d.as_ref()), None, "{w}");
        }
    }
}
