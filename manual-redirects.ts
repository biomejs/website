const localePrefixes = [
	"",
	"/es",
	"/fr",
	"/ja",
	"/ko",
	"/pl",
	"/pt-br",
	"/ru",
	"/uk",
	"/zh-cn",
];

const docsRedirects: Record<string, string> = {
	"/reference/reporters": "/reference/cli/#reporter-flags",
	"/internals/credits": "/internals/people-and-credits",
	"/guides/editors/first-party-extensions": "/configuration/editors",
	"/guides/editors/third-party-extensions":
		"/configuration/editors#other-editors",
	"/editors/introduction": "/reference/language-server",
	"/editors/first-party-extensions": "/configuration/editors",
	"/editors/third-party-extensions": "/configuration/editors#other-editors",
	"/guides/editors/create-an-extension": "/reference/language-server",
	"/guides/editors/create-a-extension": "/reference/language-server",
	"/editors/create-an-extension": "/reference/language-server",
	"/guides/getting-started": "/installation/quick-start",
	"/guides/manual-installation": "/installation/install-biome",
	"/guides/migrate-eslint-prettier": "/installation/migrate-from-other-tools",
	"/installation/migrate-eslint-prettier":
		"/installation/migrate-from-other-tools",
	"/guides/upgrade-to-biome-v2": "/installation/upgrade-to-biome-v2",
	"/guides/configure-biome": "/configuration/configure-biome",
	"/guides/integrate-in-vcs": "/configuration/integrate-with-vcs",
	"/guides/big-projects": "/configuration/big-projects",
	"/internals/language-support": "/introduction/language-support",
	"/formatter": "/guides/formatter",
	"/formatter/option-philosophy": "/guides/formatter#why-biome-has-few-options",
	"/formatter/differences-with-prettier":
		"/introduction/comparison-with-other-tools#formatting-differences",
	"/linter": "/guides/linter",
	"/linter/plugins": "/guides/plugins",
	"/assist": "/guides/assist",
	"/analyzer": "/guides/linter",
	"/analyzer/import-sorting": "/guides/assist#sort-imports",
	"/analyzer/suppressions": "/guides/suppressions",
	"/guides/investigate-slowness": "/guides/troubleshooting",
	"/community-plugins": "/guides/plugins#community-plugins",
	"/recipes/continuous-integration": "/configuration/continuous-integration",
	"/recipes/git-hooks":
		"/configuration/integrate-with-vcs#run-biome-in-git-hooks",
	"/recipes/renovate": "/installation/upgrade-biome#automate-upgrades",
	"/internals/versioning": "/installation/upgrade-biome#versioning",
	"/linter/rules-sources": "/linter/rules#rule-sources",
	"/assist/rules-sources": "/assist/actions#action-sources",
	// The rules and actions of every language now live on a single page each
	...Object.fromEntries(
		[
			"javascript",
			"css",
			"json",
			"graphql",
			"html",
			"markdown",
			"yaml",
		].flatMap((language) => [
			[`/linter/${language}/rules`, `/linter/rules#${language}`],
			[`/linter/${language}/sources`, "/linter/rules#rule-sources"],
			[
				`/assist/${language}/actions`,
				// Markdown and YAML have no actions, so the page has no section for them
				["markdown", "yaml"].includes(language)
					? "/assist/actions"
					: `/assist/actions#${language}`,
			],
			[`/assist/${language}/sources`, "/assist/actions#action-sources"],
		]),
	),
};

const globalRedirects: Record<string, string> = {
	"/blog/annoucing-biome": "/blog/announcing-biome",
};

export default {
	...Object.fromEntries(
		localePrefixes.flatMap((prefix) =>
			Object.entries(docsRedirects).map(([from, to]) => [
				`${prefix}${from}`,
				`${prefix}${to}`,
			]),
		),
	),
	...globalRedirects,
};
