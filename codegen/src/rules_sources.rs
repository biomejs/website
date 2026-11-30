use crate::lintdoc::{RuleToDocument, to_website_language};
use anyhow::Result;
use biome_analyze::RuleCategory;
use biome_string_case::Case;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::io::Write;

#[derive(Debug, Eq, PartialEq)]
struct SourceSet {
    source_rule_name: String,
    source_link: String,
    biome_rule_name: String,
    biome_link: String,
    inspired: bool,
}

impl Ord for SourceSet {
    fn cmp(&self, other: &Self) -> Ordering {
        self.source_rule_name.cmp(&other.source_rule_name)
    }
}

impl PartialOrd for SourceSet {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Writes the section that maps the rules (or actions) of other tools to Biome.
/// When several languages have the same mapping, the first language wins.
pub(crate) fn generate_rule_sources(
    buffer: &mut Vec<u8>,
    groups_by_language: Vec<BTreeMap<&str, BTreeMap<&'static str, RuleToDocument>>>,
    rule_category: RuleCategory,
) -> Result<()> {
    let (heading, biome_column, exclusive_heading, intro) = match rule_category {
        RuleCategory::Lint => (
            "Rule sources",
            "Biome rule",
            "Biome exclusive rules",
            "Many Biome rules are based on rules from other linters. Use the tables below to find the Biome equivalent of a rule you already use.",
        ),
        RuleCategory::Action => (
            "Action sources",
            "Biome action",
            "Biome exclusive actions",
            "Many Biome actions are based on rules from other tools. Use the tables below to find the Biome equivalent of a rule you already use.",
        ),
        _ => unreachable!(""),
    };
    let prefix_path = match rule_category {
        RuleCategory::Lint => "linter/rules",
        RuleCategory::Action => "assist/actions",
        _ => unreachable!(""),
    };

    let mut rules_by_source = BTreeMap::<String, BTreeSet<SourceSet>>::new();
    let mut exclusive_biome_rules = BTreeMap::<String, String>::new();

    for groups in groups_by_language {
        let rules = groups
            .into_values()
            .flatten()
            .collect::<BTreeMap<&str, RuleToDocument>>();

        for (rule_name, rule_to_document) in rules {
            for (_, metadata) in rule_to_document.language_to_metadata {
                if metadata.version == "next" {
                    continue;
                }
                let kebab_rule_name = Case::Kebab.convert(rule_name);
                let biome_link = format!(
                    "/{prefix_path}/{kebab_rule_name}/{}",
                    to_website_language(metadata.language)
                );
                if metadata.sources.is_empty() {
                    exclusive_biome_rules
                        .entry(rule_name.to_string())
                        .or_insert(biome_link);
                } else {
                    for source_with_kind in metadata.sources {
                        let source = &source_with_kind.source;
                        rules_by_source
                            .entry(format!("{source}"))
                            .or_default()
                            .insert(SourceSet {
                                biome_rule_name: rule_name.to_string(),
                                biome_link: biome_link.clone(),
                                source_link: source.to_rule_url(),
                                source_rule_name: source.as_rule_name().to_string(),
                                inspired: source_with_kind.kind.is_inspired(),
                            });
                    }
                }
            }
        }
    }

    writeln!(buffer, "\n## {heading}")?;
    writeln!(buffer)?;
    writeln!(buffer, "{intro}")?;
    writeln!(buffer)?;
    writeln!(
        buffer,
        "A rule marked as **inspired** is not a direct port of the original rule, so its behavior can differ. Biome rules might also support fewer options than the original."
    )?;

    writeln!(buffer, "\n### {exclusive_heading}")?;
    writeln!(buffer)?;
    for (rule, link) in exclusive_biome_rules {
        writeln!(buffer, "- [{rule}]({link})")?;
    }

    for (source, rules) in rules_by_source {
        writeln!(buffer, "\n### {source}")?;
        writeln!(buffer)?;
        writeln!(buffer, "| {source} rule | {biome_column} |")?;
        writeln!(buffer, "| --- | --- |")?;

        push_to_table(rules, buffer)?;
    }

    Ok(())
}

fn push_to_table(source_set: BTreeSet<SourceSet>, buffer: &mut Vec<u8>) -> Result<()> {
    for source_set in source_set {
        write!(
            buffer,
            "| [{}]({}) | [{}]({})",
            source_set.source_rule_name,
            source_set.source_link,
            source_set.biome_rule_name,
            source_set.biome_link
        )?;

        if source_set.inspired {
            write!(buffer, " (inspired)")?;
        }
        writeln!(buffer, " |")?;
    }

    Ok(())
}
