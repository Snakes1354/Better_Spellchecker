//! Autocorrect-as-you-type: near-certain typos only.
//!
//! The rule from the spec: only fix words that are obviously typos, never
//! touch real words, names, or anything in the personal dictionary. So:
//!   * the fix comes from this hand-checked table (no guessing), and
//!   * the engine double-checks at runtime that the typo is NOT a dictionary
//!     word and the fix IS one (see `Checker::autocorrect`).
//!
//! Words deliberately left out because they are also real words:
//! "cant", "wont", "ill", "were", "its", "lets", "hell", "shell", "id".

/// (typo, correction). All lowercase; capitalisation is copied from what you typed.
pub const TYPOS: &[(&str, &str)] = &[
    // Swapped letters
    ("teh", "the"), ("hte", "the"), ("taht", "that"), ("thta", "that"), ("adn", "and"),
    ("nad", "and"), ("waht", "what"), ("whta", "what"), ("wiht", "with"), ("wtih", "with"),
    ("jsut", "just"), ("becuase", "because"), ("becasue", "because"), ("beacuse", "because"),
    ("thier", "their"), ("freind", "friend"), ("freinds", "friends"), ("wierd", "weird"),
    ("recieve", "receive"), ("recieved", "received"), ("reciept", "receipt"),
    ("beleive", "believe"), ("beleived", "believed"), ("acheive", "achieve"),
    ("acheived", "achieved"), ("peice", "piece"), ("thsi", "this"), ("tihs", "this"),
    ("yuo", "you"), ("yoru", "your"), ("knwo", "know"), ("konw", "know"), ("aobut", "about"),
    ("abotu", "about"), ("whihc", "which"), ("wich", "which"), ("woudl", "would"),
    ("wouldnt", "wouldn't"), ("coudl", "could"), ("shoudl", "should"), ("ahve", "have"),
    ("hvae", "have"), ("thnig", "thing"), ("thign", "thing"), ("liek", "like"),
    ("somthing", "something"), ("someting", "something"), ("nothign", "nothing"),
    ("aslo", "also"), ("alos", "also"), ("tehre", "there"), ("thre", "there"),
    ("theyre", "they're"),
    // Missing apostrophes (only where the apostrophe-less form isn't a word)
    ("dont", "don't"), ("doesnt", "doesn't"), ("didnt", "didn't"), ("isnt", "isn't"),
    ("arent", "aren't"), ("wasnt", "wasn't"), ("werent", "weren't"), ("havent", "haven't"),
    ("hasnt", "hasn't"), ("hadnt", "hadn't"), ("couldnt", "couldn't"),
    ("shouldnt", "shouldn't"), ("mustnt", "mustn't"), ("youre", "you're"),
    ("thats", "that's"), ("theres", "there's"), ("heres", "here's"),
    ("youve", "you've"), ("weve", "we've"), ("theyve", "they've"), ("youll", "you'll"),
    ("theyll", "they'll"), ("ive", "I've"), ("im", "I'm"),
    // Classic misspellings
    ("alot", "a lot"), ("definately", "definitely"), ("definatly", "definitely"),
    ("seperate", "separate"), ("seperately", "separately"), ("occured", "occurred"),
    ("occurence", "occurrence"), ("untill", "until"), ("tommorow", "tomorrow"),
    ("tommorrow", "tomorrow"), ("tomorow", "tomorrow"), ("goverment", "government"),
    ("enviroment", "environment"), ("existance", "existence"), ("independant", "independent"),
    ("accomodate", "accommodate"), ("accomodation", "accommodation"), ("adress", "address"),
    ("begining", "beginning"), ("calender", "calendar"), ("comming", "coming"),
    ("commited", "committed"), ("concious", "conscious"), ("embarass", "embarrass"),
    ("embarassed", "embarrassed"), ("finaly", "finally"), ("foriegn", "foreign"),
    ("fourty", "forty"), ("gaurd", "guard"), ("happend", "happened"), ("immediatly", "immediately"),
    ("interupt", "interrupt"), ("knowlege", "knowledge"), ("libary", "library"),
    ("neccessary", "necessary"), ("necesary", "necessary"), ("noticable", "noticeable"),
    ("persistant", "persistent"), ("posession", "possession"), ("prefered", "preferred"),
    ("probaly", "probably"), ("probly", "probably"), ("realy", "really"),
    ("reccomend", "recommend"), ("recomend", "recommend"), ("refered", "referred"),
    ("relevent", "relevant"), ("remeber", "remember"), ("rember", "remember"),
    ("responsability", "responsibility"), ("succesful", "successful"),
    ("successfull", "successful"), ("suprise", "surprise"), ("truely", "truly"),
    ("unfortunatly", "unfortunately"), ("usualy", "usually"), ("wether", "whether"),
    ("wednsday", "Wednesday"), ("febuary", "February"), ("arguement", "argument"),
    ("basicly", "basically"), ("beautifull", "beautiful"), ("buisness", "business"),
    ("completly", "completely"), ("diffrent", "different"), ("diferent", "different"),
    ("dissapoint", "disappoint"), ("dissapointed", "disappointed"), ("excercise", "exercise"),
    ("experiance", "experience"), ("familar", "familiar"), ("grammer", "grammar"),
    ("harrass", "harass"), ("heigth", "height"), ("hieght", "height"), ("ignorence", "ignorance"),
    ("intresting", "interesting"), ("intrested", "interested"), ("langauge", "language"),
    ("lenght", "length"), ("maintainance", "maintenance"), ("millenium", "millennium"),
    ("mispell", "misspell"), ("mispelled", "misspelled"), ("occassion", "occasion"),
    ("oppurtunity", "opportunity"), ("paralell", "parallel"), ("particuarly", "particularly"),
    ("peple", "people"), ("poeple", "people"), ("pronounciation", "pronunciation"),
    ("publically", "publicly"), ("questionaire", "questionnaire"), ("recieving", "receiving"),
    ("rythm", "rhythm"), ("sentance", "sentence"), ("similiar", "similar"),
    ("speach", "speech"), ("stregth", "strength"), ("tounge", "tongue"),
    ("togehter", "together"), ("tecnology", "technology"), ("writting", "writing"),
    ("wrting", "writing"), ("yeild", "yield"),
];

/// Look up a typed word in the typo table. `None` if it isn't a known typo.
pub fn lookup(word: &str) -> Option<&'static str> {
    let lower = word.to_lowercase();
    TYPOS
        .iter()
        .find(|(typo, fix)| *typo == lower && typo != fix)
        .map(|(_, fix)| *fix)
}
