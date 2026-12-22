use crate::lintdoc::to_website_language;
use crate::project_root;
use biome_analyze::{
    FixKind, GroupCategory, Queryable, RegistryVisitor, Rule, RuleCategory, RuleGroup,
    RuleMetadata, RuleSourceWithKind,
};
use biome_css_syntax::CssLanguage;
use biome_graphql_syntax::GraphqlLanguage;
use biome_html_syntax::HtmlLanguage;
use biome_js_syntax::JsLanguage;
use biome_json_formatter::context::JsonFormatOptions;
use biome_json_parser::{JsonParserOptions, parse_json};
use biome_json_syntax::JsonLanguage;
use biome_markdown_syntax::MarkdownLanguage;
use biome_rowan::Language;
use biome_string_case::Case;
use biome_yaml_syntax::YamlLanguage;
use schemars::{JsonSchema, schema_for};
use serde::Serialize;
use serde_json::to_string;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;

#[derive(Default, Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
#[schemars(title = "RulesMetadata")]
struct Metadata {
    lints: Rules,
    syntax: Rules,
    assist: Rules,
    #[serde(skip)]
    current_category: Option<RuleCategory>,
    #[serde(skip)]
    current_group: Option<String>,
}

#[derive(Default, Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
struct Rules {
    languages:
        BTreeMap<RuleLanguageMeta, BTreeMap<RuleGroupMeta, BTreeMap<RuleNameMeta, JsonMetadata>>>,
    number_or_rules: u16,
}

#[derive(Default, Debug, Serialize, Ord, PartialOrd, PartialEq, Eq, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
struct RuleGroupMeta(&'static str);

impl From<&'static str> for RuleGroupMeta {
    fn from(value: &'static str) -> Self {
        Self(value)
    }
}

#[derive(Default, Debug, Serialize, Ord, PartialOrd, PartialEq, Eq, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
struct RuleLanguageMeta(&'static str);

impl From<&'static str> for RuleLanguageMeta {
    fn from(value: &'static str) -> Self {
        Self(value)
    }
}

#[derive(Default, Debug, Serialize, Ord, PartialOrd, PartialEq, Eq, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
struct RuleNameMeta(&'static str);

impl From<&'static str> for RuleNameMeta {
    fn from(value: &'static str) -> Self {
        Self(value)
    }
}

#[derive(Default, Debug, Serialize, JsonSchema)]
#[serde(rename_all = "camelCase", default)]
struct JsonMetadata {
    /// It marks if a rule is deprecated, and if so a reason has to be provided.
    pub deprecated: bool,
    /// The version when the rule was implemented
    pub version: String,
    /// The name of this rule, displayed in the diagnostics it emits
    pub name: String,
    /// The rule's documentation URL
    pub link: String,
    /// Whether a rule is recommended or not
    pub recommended: bool,
    /// The kind of fix
    pub fix_kind: FixKind,
    /// The source metadata of the rule
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub sources: Vec<RuleSourceWithKind>,

    pub docs: String,
}

impl JsonMetadata {
    fn from_rule(value: RuleMetadata, category: RuleCategory) -> Self {
        let docs_path = match category {
            RuleCategory::Action => "assist/actions",
            RuleCategory::Lint | RuleCategory::Syntax | RuleCategory::Transformation => {
                "linter/rules"
            }
        };
        Self {
            deprecated: value.deprecated.is_some(),
            version: value.version.to_string(),
            name: value.name.to_string(),
            sources: value.sources.to_vec(),
            link: format!(
                "https://biomejs.dev/{}/{}/{}",
                docs_path,
                Case::Kebab.convert(value.name),
                to_website_language(value.language)
            ),
            recommended: value.recommended,
            fix_kind: value.fix_kind,
            docs: value.docs.to_string(),
        }
    }
}

impl Metadata {
    fn register_rule<R, L>(&mut self)
    where
        L: Language,
        R: Rule<Query: Queryable<Language = L, Output: Clone>> + 'static,
    {
        match self.current_category.expect("Category to exists.") {
            RuleCategory::Syntax => {
                self.syntax.number_or_rules += 1;
                let languages = self
                    .syntax
                    .languages
                    .entry(R::METADATA.language.into())
                    .or_default();
                let group = languages.entry(R::Group::NAME.into()).or_default();

                group.insert(
                    R::METADATA.name.into(),
                    JsonMetadata::from_rule(R::METADATA, RuleCategory::Syntax),
                );
            }
            RuleCategory::Lint => {
                self.lints.number_or_rules += 1;
                let languages = self
                    .lints
                    .languages
                    .entry(R::METADATA.language.into())
                    .or_default();
                let group = languages.entry(R::Group::NAME.into()).or_default();

                group.insert(
                    R::METADATA.name.into(),
                    JsonMetadata::from_rule(R::METADATA, RuleCategory::Lint),
                );
            }
            RuleCategory::Action => {
                self.assist.number_or_rules += 1;
                let languages = self
                    .assist
                    .languages
                    .entry(R::METADATA.language.into())
                    .or_default();
                let group = languages.entry(R::Group::NAME.into()).or_default();

                group.insert(
                    R::METADATA.name.into(),
                    JsonMetadata::from_rule(R::METADATA, RuleCategory::Action),
                );
            }
            RuleCategory::Transformation => {}
        }
    }
}

impl RegistryVisitor<JsLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = JsLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }

    fn record_group<G: RuleGroup<Language = JsLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }

    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = JsLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, JsLanguage>();
    }
}

impl RegistryVisitor<JsonLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = JsonLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }

    fn record_group<G: RuleGroup<Language = JsonLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }

    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = JsonLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, JsonLanguage>();
    }
}

impl RegistryVisitor<CssLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = CssLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }

    fn record_group<G: RuleGroup<Language = CssLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }

    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = CssLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, CssLanguage>();
    }
}

impl RegistryVisitor<GraphqlLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = GraphqlLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }
    fn record_group<G: RuleGroup<Language = GraphqlLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = GraphqlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, GraphqlLanguage>();
    }
}

impl RegistryVisitor<HtmlLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = HtmlLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }
    fn record_group<G: RuleGroup<Language = HtmlLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = HtmlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, HtmlLanguage>();
    }
}

impl RegistryVisitor<MarkdownLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = MarkdownLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }
    fn record_group<G: RuleGroup<Language = MarkdownLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = MarkdownLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, MarkdownLanguage>();
    }
}

impl RegistryVisitor<YamlLanguage> for Metadata {
    fn record_category<C: GroupCategory<Language = YamlLanguage>>(&mut self) {
        self.current_category = Some(C::CATEGORY);
        C::record_groups(self);
    }
    fn record_group<G: RuleGroup<Language = YamlLanguage>>(&mut self) {
        self.current_group = Some(G::NAME.to_string());
        G::record_rules(self);
    }
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = YamlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, YamlLanguage>();
    }
}

pub fn generate_json_metadata() -> anyhow::Result<()> {
    println!("Project root {}", project_root().display());
    let metadata_file = project_root().join("src/pages/metadata/rules.json.js");
    let schema_file = project_root().join("src/pages/metadata/schema.json.js");

    if metadata_file.exists() {
        fs::remove_file(&metadata_file)?;
    }
    let mut visitor = Metadata::default();
    biome_js_analyze::visit_registry(&mut visitor);
    biome_json_analyze::visit_registry(&mut visitor);
    biome_css_analyze::visit_registry(&mut visitor);
    biome_graphql_analyze::visit_registry(&mut visitor);
    biome_html_analyze::visit_registry(&mut visitor);
    biome_markdown_analyze::visit_registry(&mut visitor);
    biome_yaml_analyze::visit_registry(&mut visitor);

    let content = serde_json::to_string_pretty(&visitor)?;

    let content = format!(
        r#"export function GET() {{
	const schema = {content};
	return new Response(JSON.stringify(schema), {{
		status: 200,
		headers: {{
			"content-type": "application/json",
		}},
	}});
}}
"#
    );
    let schema = schema_for!(Metadata);
    let json_schema = to_string(&schema)?;
    let parsed = parse_json(&json_schema, JsonParserOptions::default());
    let formatted =
        biome_json_formatter::format_node(JsonFormatOptions::default(), &parsed.syntax())?
            .print()?;

    println!("Metadata file {}", metadata_file.display());
    fs::write(metadata_file, content)?;

    let content = format!(
        r#"export function GET() {{
	const schema = {};
	return new Response(JSON.stringify(schema), {{
		status: 200,
		headers: {{
			"content-type": "application/json",
		}},
	}});
}}
"#,
        formatted.as_code()
    );
    println!("Schema file {}", schema_file.display());
    fs::write(schema_file, content)?;

    Ok(())
}

#[derive(Default, Debug)]
struct RuleNames {
    lints: BTreeMap<&'static str, BTreeSet<&'static str>>,
    actions: BTreeMap<&'static str, BTreeSet<&'static str>>,
}

impl RuleNames {
    fn register_rule<R, L>(&mut self)
    where
        L: Language,
        R: Rule<Query: Queryable<Language = L, Output: Clone>> + 'static,
    {
        let names = match <R::Group as RuleGroup>::Category::CATEGORY {
            RuleCategory::Lint => &mut self.lints,
            RuleCategory::Action => &mut self.actions,
            _ => return,
        };
        names
            .entry(R::Group::NAME)
            .or_default()
            .insert(R::METADATA.name);
    }
}

impl RegistryVisitor<JsLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = JsLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, JsLanguage>();
    }
}

impl RegistryVisitor<JsonLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = JsonLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, JsonLanguage>();
    }
}

impl RegistryVisitor<CssLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = CssLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, CssLanguage>();
    }
}

impl RegistryVisitor<GraphqlLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = GraphqlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, GraphqlLanguage>();
    }
}

impl RegistryVisitor<HtmlLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = HtmlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, HtmlLanguage>();
    }
}

impl RegistryVisitor<MarkdownLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = MarkdownLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, MarkdownLanguage>();
    }
}

impl RegistryVisitor<YamlLanguage> for RuleNames {
    fn record_rule<R>(&mut self)
    where
        R: Rule<Query: Queryable<Language = YamlLanguage, Output: Clone>> + 'static,
    {
        self.register_rule::<R, YamlLanguage>();
    }
}

pub fn generate_playground_rules() -> anyhow::Result<()> {
    let mut visitor = RuleNames::default();
    biome_js_analyze::visit_registry(&mut visitor);
    biome_json_analyze::visit_registry(&mut visitor);
    biome_css_analyze::visit_registry(&mut visitor);
    biome_graphql_analyze::visit_registry(&mut visitor);
    biome_html_analyze::visit_registry(&mut visitor);
    biome_markdown_analyze::visit_registry(&mut visitor);
    biome_yaml_analyze::visit_registry(&mut visitor);

    for (filename, constant, names) in [
        ("lintRules.ts", "LINT_RULES", visitor.lints),
        ("assistActions.ts", "ASSIST_ACTIONS", visitor.actions),
    ] {
        let rules_file = project_root()
            .join("src/playground/generated")
            .join(filename);
        let content = format!(
            r#"// This file is generated by codegen/src/metadata.rs
export const {constant} = {{
	preset: {{
		recommended: "recommended",
		all: "all",
		none: "none"
	}},
{}
}} as const;"#,
            names
                .into_iter()
                .map(|(group, names)| format!(
                    r#"  {group}: {{
{}
  }} as const,"#,
                    names
                        .into_iter()
                        .map(|name| format!("    {name}: \"{name}\","))
                        .collect::<Vec<_>>()
                        .join("\n")
                ))
                .collect::<Vec<_>>()
                .join("\n")
        );

        fs::write(rules_file, content)?;
    }

    Ok(())
}
