//! Developer tool: check text from the command line.
//!   cargo run -p bs_core --release --example check -- "Some text to check."
//!   echo "Some text" | cargo run -p bs_core --release --example check

use std::io::Read;

fn main() {
    let mut text = std::env::args().skip(1).collect::<Vec<_>>().join(" ");
    if text.is_empty() {
        std::io::stdin().read_to_string(&mut text).expect("read stdin");
    }

    let started = std::time::Instant::now();
    let mut checker = bs_core::Checker::default();
    let loaded = started.elapsed();

    let started = std::time::Instant::now();
    let issues = checker.check(&text);
    let checked = started.elapsed();

    for issue in &issues {
        let fixes: Vec<_> = issue.fixes.iter().map(|f| f.label.as_str()).collect();
        println!(
            "[{:?}] {:?} ({}) {} -> {}",
            issue.category, issue.text, issue.rule, issue.message, fixes.join(" | ")
        );
    }
    eprintln!("{} issue(s). Engine load {loaded:?}, check {checked:?}.", issues.len());
}
