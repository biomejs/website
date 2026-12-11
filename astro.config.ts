import { satteri } from "@astrojs/markdown-satteri";
import netlify from "@astrojs/netlify";
import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import type { AstroIntegration } from "astro";
import { defineConfig, fontProviders } from "astro/config";
import starlightBlog from "starlight-blog";
import starlightChangelogs, {
	makeChangelogsSidebarLinks,
} from "starlight-changelogs";
import starlightLinksValidator from "starlight-links-validator";
import { type Plugin, searchForWorkspaceRoot } from "vite";
import manualRedirects from "./manual-redirects.ts";
import { version as biomeVersion } from "./node_modules/@biomejs/wasm-web/package.json" with {
	type: "json",
};
import { version as prettierVersion } from "./node_modules/prettier/package.json" with {
	type: "json",
};
import redirects from "./redirects.js";
import gritqlGrammar from "./src/grammars/gritql.tmLanguage.json" with {
	type: "json",
};

const gritqlLanguage = {
	...gritqlGrammar,
	name: "gritql",
	displayName: "GritQL",
	aliases: ["grit"],
	// The grammar embeds `source.js` in foreign function bodies. This has to be
	// lazy: Expressive Code only loads `embeddedLangsLazy` alongside the
	// grammar, while `embeddedLangs` must already be loaded.
	embeddedLangsLazy: ["javascript"],
};

/**
 * `@astrojs/compiler-binding` only ships a native Node entry point, but
 * `prettier-plugin-astro` imports it through `@astrojs/compiler-rs`. In the
 * browser (the playground's Prettier worker), use the WASM build instead.
 */
function astroCompilerWasm(): Plugin {
	return {
		name: "astro-compiler-wasm",
		enforce: "pre",
		applyToEnvironment: (environment) => environment.name === "client",
		resolveId(source) {
			if (source === "@astrojs/compiler-binding") {
				// Resolved from the project root, where it's a direct dependency
				return this.resolve("@astrojs/compiler-binding-wasm32-wasi");
			}
			return null;
		},
	};
}

const plugins = [
	starlightBlog({
		title: {
			en: "Blog",
			ja: "ブログ",
			"zh-CN": "博客",
			pl: "Blog",
		},
		metrics: {
			readingTime: true,
		},
		authors: {
			arendjr: {
				name: "Arend van Beelen jr.",
				picture: "https://avatars.githubusercontent.com/u/533294?s=25&v=4",
				url: "https://arendjr.nl/",
			},
			conaclos: {
				name: "Victorien Elvinger",
				picture: "https://avatars.githubusercontent.com/u/2358560?s=25&v=4",
				url: "https://bsky.app/profile/conaclos.bsky.social",
			},
			dyc3: {
				name: "Carson McManus",
				picture: "https://avatars.githubusercontent.com/u/1808807?s=25&v=4",
				url: "https://github.com/dyc3",
			},
			ema: {
				name: "Emanuele Stoppa",
				picture: "https://avatars.githubusercontent.com/u/602478?s=25&v=4",
				url: "https://bsky.app/profile/ematipico.xyz",
			},
			nhedger: {
				name: "Nicolas Hedger",
				picture: "https://avatars.githubusercontent.com/u/649677?s=25&v=4",
				url: "https://bsky.app/profile/hedger.ch",
			},
			netail: {
				name: "Maikel van Dort",
				picture: "https://avatars.githubusercontent.com/u/11695769?s=25&v=4",
				url: "https://bsky.app/profile/netail.dev",
			},
			team: {
				name: "Biome Core Team, Biome Maintainers",
				picture: "/img/logo-avatar.png",
			},
			core: {
				name: "Biome Core Team",
				picture: "/img/logo-avatar.png",
			},
		},
	}),
	starlightLinksValidator({
		// TODO: enable once `next` is merged into `main`
		errorOnInvalidHashes: false,
		failOnError: false, // There are some bugs where it plugin doesn't pick up some redirects
		exclude: [
			"/playground",
			"/playground/",
			"/playground/**/*",
			"/linter/rules/",
			"/linter/rules/**/*",
			"/linter/rule-sources/",
			"/reference/cli/",
			"/blog/**/*",
			"/enterprise",
			"/internals/changelog",
			"/internals/changelog/",
			"/internals/changelog/**/*",
			"/chat",
			"/i18n-dashboard/",
		],
	}),
	starlightChangelogs(),
];

/**
 * Renders the Lunaria i18n dashboard at `/i18n-dashboard`.
 * See `lunaria.config.ts` and `src/components/LunariaDashboard.astro`.
 */
function lunariaDashboard(): AstroIntegration {
	return {
		name: "lunaria-dashboard",
		hooks: {
			"astro:config:setup": ({ injectRoute }) => {
				injectRoute({
					pattern: "/i18n-dashboard",
					entrypoint: "./src/components/LunariaDashboard.astro",
				});
			},
		},
	};
}

// https://astro.build/config
export default defineConfig({
	site: "https://biomejs.dev",
	fonts: [
		{
			name: "JetBrains Mono",
			cssVariable: "--font-jetbrains-mono",
			provider: fontProviders.fontsource(),
			weights: [400, 700],
			styles: ["normal"],
			subsets: ["latin"],
			fallbacks: ["monospace"],
		},
		{
			name: "Geist",
			cssVariable: "--font-geist",
			provider: fontProviders.fontsource(),
			weights: [400, 500, 600, 700],
			styles: ["normal", "italic"],
			subsets: ["latin", "latin-ext", "cyrillic", "cyrillic-ext"],
			fallbacks: ["sans-serif"],
		},
	],
	output: "static",
	compressHTML: true,
	redirects: {
		...redirects,
		...manualRedirects,
	},
	integrations: [
		react(),
		starlight({
			title: "Biome",
			defaultLocale: "root",
			plugins,
			expressiveCode: {
				shiki: {
					langs: [gritqlLanguage],
					langAlias: {
						block: "txt",
						cjs: "javascript",
						editorconfig: "ini",
						"js,expect_diagnostic": "javascript",
						svg: "html",
						"ts,expect_diagnostic": "typescript",
						"vue,expect_diagnostic": "vue",
					},
				},
			},
			routeMiddleware: "./src/routeData.ts",
			locales: {
				root: {
					label: "English",
					lang: "en",
				},
				es: {
					label: "Español",
					lang: "es",
				},
				fr: {
					label: "Français",
					lang: "fr",
				},
				ja: {
					label: "日本語",
					lang: "ja",
				},
				"zh-cn": {
					label: "简体中文",
					lang: "zh-CN",
				},
				pl: {
					label: "Polski",
					lang: "pl",
				},
				"pt-br": {
					label: "Português",
					lang: "pt-BR",
				},
				uk: {
					label: "Українська",
					lang: "uk",
				},
				ru: {
					label: "Русский",
					lang: "ru",
				},
			},
			sidebar: [
				{
					label: "Introduction",
					items: [
						{
							label: "Why Biome?",
							link: "/introduction/why-biome",
						},
						{
							label: "Comparison with other tools",
							link: "/introduction/comparison-with-other-tools",
						},
						{
							label: "Language support",
							link: "/introduction/language-support",
							translations: {
								es: "Soporte de lenguas",
								fr: "Langages pris en charge",
								ja: "言語サポート",
								"zh-CN": "语言支持",
								pl: "Obsługa języków",
								"pt-BR": "Suporte de linguagens",
								uk: "Підтримка мов",
								ru: "Поддержка языков",
							},
						},
					],
				},
				{
					label: "Installation",
					items: [
						{
							label: "Quick start",
							link: "/installation/quick-start",
						},
						{
							label: "Install Biome",
							link: "/installation/install-biome",
						},
						{
							label: "Migrate from other tools",
							link: "/installation/migrate-from-other-tools",
							translations: {
								es: "Migrar de ESLint & Prettier",
								fr: "Migrer depuis ESLint & Prettier",
								ja: "ESLintとPrettierからの移行",
								"zh-CN": "从 ESLint 和 Prettier 迁移",
								pl: "Migracja z ESLint & Prettier",
								uk: "Міграція з ESLint & Prettier",
								ru: "Миграция с ESLint & Prettier",
								"pt-BR": "Migre do ESLint e Prettier",
							},
						},
						{ label: "Upgrade Biome", link: "/installation/upgrade-biome" },
						...makeChangelogsSidebarLinks([
							{ type: "all", base: "internals/changelog", label: "Changelog" },
						]),
					],
				},
				{
					label: "Configuration",
					items: [
						{
							label: "Configure your project",
							link: "/configuration/configure-biome",
							translations: {
								es: "Configurar Biome",
								fr: "Configurer Biome",
								ja: "Biome の設定",
								"zh-CN": "配置 Biome",
								pl: "Konfiguracja Biome",
								"pt-BR": "Configurar o Biome",
								uk: "Налаштування Biome",
								ru: "Настройка Biome",
							},
						},
						{
							label: "Set up your editor",
							link: "/configuration/editors",
						},
						{
							label: "Integrate with your VCS",
							link: "/configuration/integrate-with-vcs",
							translations: {
								es: "Integrar Biome con tu VCS",
								fr: "Intégrer Biome à votre VCS",
								ja: "Biome をあなたの VCS と統合する",
								"zh-CN": "与版本控制系统集成",
								pl: "Integracja Biome z Twoim VCS",
								"pt-BR": "Integre o Biome com seu VCS",
								uk: "Інтеграція Biome з вашою VCS",
								ru: "Интеграция Biome с вашей VCS",
							},
						},
						{
							label: "Add to your CI pipeline",
							link: "/configuration/continuous-integration",
							translations: {
								es: "Integración continua",
								fr: "Intégration continue",
								ja: "継続的インテグレーション",
								"zh-CN": "CI 环境集成",
								pl: "Ciągła integracja",
								"pt-BR": "Integração Contínua",
								uk: "Безперервна інтеграція",
								ru: "Непрерывная интеграция",
							},
						},
						{
							label: "Use in big projects",
							link: "/configuration/big-projects",
							translations: {
								es: "Usar Biome en proyectos grandes",
								fr: "Utiliser Biome dans de gros projets",
								ja: "大規模プロジェクトでのBiomeの使用方法",
								"zh-CN": "大型项目中使用 Biome",
								pl: "Używanie Biome w dużych projektach",
								"pt-BR": "Usando o Biome em projetos grandes",
								uk: "Використання Biome в великих проектах",
								ru: "Применение Biome в крупных проектах",
							},
						},
					],
				},
				{
					label: "Guides",
					translations: {
						es: "Guías",
						ja: "ガイド",
						"zh-CN": "使用指南",
						pl: "Przewodniki",
						"pt-BR": "Guias",
						ru: "Гайды",
						uk: "Гайди",
					},
					items: [
						{ label: "Formatter", link: "/guides/formatter" },
						{ label: "Linter", link: "/guides/linter" },
						{ label: "Assist", link: "/guides/assist" },
						{
							label: "Suppressions",
							link: "/guides/suppressions",
							translations: {
								es: "Supresiones",
								fr: "Suppressions",
								ja: "抑制",
								"zh-CN": "禁用检查",
								pl: "Pomijanie",
								"pt-BR": "Supressões",
								uk: "Придушення",
								ru: "Подавления",
							},
						},
						{
							label: "Plugins",
							link: "/guides/plugins",
							translations: {
								ja: "プラグイン",
								"zh-CN": "插件系统",
								pl: "Wtyczki",
								ru: "Плагины",
							},
						},
						{ label: "Publish packages", link: "/guides/publish-packages" },
						{ label: "Troubleshooting", link: "/guides/troubleshooting" },
					],
				},
				{
					label: "Rules and actions",
					items: [
						{ label: "Lint rules", link: "/linter/rules" },
						{
							label: "Domains",
							link: "/linter/domains",
							translations: {
								ja: "ドメイン",
								"zh-CN": "领域",
								pl: "Domeny",
								ru: "Домены",
							},
						},
						{ label: "Assist actions", link: "/assist/actions" },
					],
				},
				{
					label: "Reference",
					translations: {
						es: "Referencia",
						fr: "Références",
						ja: "リファレンス",
						"zh-CN": "参考文档",
						pl: "Dokumentacja",
						"pt-BR": "Referências",
						uk: "Довідка",
						ru: "Справка",
					},
					items: [
						{
							label: "Configuration",
							link: "/reference/configuration",
							translations: {
								es: "Configuración",
								ja: "設定",
								"zh-CN": "配置",
								pl: "Konfiguracja",
								"pt-BR": "Configuração",
								uk: "Конфігурація",
								ru: "Параметры",
							},
						},
						{
							label: "CLI",
							link: "/reference/cli",
						},
						{
							label: "Diagnostics",
							link: "/reference/diagnostics",
							translations: {
								es: "Diagnósticos",
								ja: "診断",
								"zh-CN": "诊断",
								pl: "Diagnostyka",
								ru: "Диагностика",
							},
						},
						{
							label: "Environment variables",
							link: "/reference/environment-variables",
							translations: {
								es: "Variables de entorno",
								fr: "Variables d’environnement",
								uk: "Змінні середовища",
								ja: "環境変数",
								"zh-CN": "环境变量",
								pl: "Zmienne środowiskowe",
								ru: "Переменные окружения",
							},
						},
						{
							label: "GritQL syntax",
							link: "/reference/gritql",
						},
						{
							label: "JavaScript plugin API",
							link: "/reference/javascript-plugins",
						},
						{ label: "VS Code", link: "/reference/vscode" },
						{ label: "Zed", link: "/reference/zed" },
						{
							label: "Language server",
							link: "/reference/language-server",
						},
						{ label: "Daemon requests", link: "/reference/daemon" },
					],
				},
			],
			logo: {
				light: "./src/assets/svg/logo-light-transparent.svg",
				dark: "./src/assets/svg/logo-dark-transparent.svg",
				replacesTitle: true,
			},
			favicon: "/img/favicon.svg",
			head: [
				{
					tag: "link",
					attrs: {
						rel: "icon",
						type: "image/x-icon",
						href: "/img/favicon.ico",
					},
				},
			],
			customCss: [
				// Relative path to your custom CSS file
				"./src/styles/index.css",
			],
			social: [
				{
					icon: "discord",
					label: "Discord",
					href: "https://biomejs.dev/chat",
				},
				{
					icon: "github",
					label: "GitHub",
					href: "https://github.com/biomejs/biome",
				},
				{
					icon: "mastodon",
					label: "Mastodon",
					href: "https://fosstodon.org/@biomejs",
				},
				{
					icon: "openCollective",
					label: "Open Collective",
					href: "https://opencollective.com/biome",
				},
				{
					icon: "youtube",
					label: "YouTube",
					href: "https://youtube.com/@Biomejs",
				},
				{
					icon: "blueSky",
					label: "BlueSky",
					href: "https://bsky.app/profile/biomejs.dev",
				},
			],
			editLink: {
				baseUrl: "https://github.com/biomejs/website/edit/main/",
			},
			components: {
				Head: "./src/components/starlight/Head.astro",
				Header: "./src/components/starlight/Header.astro",
				SiteTitle: "./src/components/starlight/SiteTitle.astro",
				Hero: "./src/components/starlight/Hero.astro",
				LanguageSelect: "./src/components/starlight/LanguageSelect.astro",
				MobileMenuFooter: "./src/components/starlight/MobileMenuFooter.astro",
				Footer: "./src/components/starlight/Footer.astro",
				PageSidebar: "./src/components/starlight/PageSidebar.astro",
				PageTitle: "./src/components/starlight/PageTitle.astro",
			},
		}),
		...(process.env?.E2E !== "true" ? [lunariaDashboard()] : []),
	],

	...(process.env?.E2E !== "true"
		? {
				adapter: netlify({
					imageCDN: false,
				}),
			}
		: {}),

	build: {
		format: "directory",
	},
	image: {
		domains: [
			"github.com",
			"avatars.githubusercontent.com",
			"raw.githubusercontent.com",
			"img.shields.io",
		],
	},

	markdown: {
		processor: satteri(),
		syntaxHighlight: "shiki",
		shikiConfig: {
			langs: [gritqlLanguage],
			langAlias: {
				cjs: "javascript",
				cts: "javascript",
				block: "txt",
			},
		},
	},
	experimental: {
		collectionStorage: "chunked",
	},

	vite: {
		plugins: [astroCompilerWasm()],

		worker: {
			format: "es",
			plugins: () => [astroCompilerWasm()],
		},

		optimizeDeps: {
			// Pre-bundling would bypass `astroCompilerWasm` and break the
			// relative URL to the compiler's `.wasm` file
			exclude: ["prettier-plugin-astro"],
			include: ["prettier-plugin-astro > sass-formatter"],
		},

		server: {
			fs: {
				// https://vitejs.dev/config/server-options.html#server-fs-allow
				allow: [searchForWorkspaceRoot(process.cwd())],
			},
		},

		define: {
			PRETTIER_VERSION: JSON.stringify(prettierVersion),
			BIOME_VERSION: JSON.stringify(biomeVersion),
		},

		css: {
			lightningcss: {
				drafts: {
					customMedia: true,
				},
			},
		},
	},
});
