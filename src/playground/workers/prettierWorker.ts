import type { WhitespaceSensitivity } from "@biomejs/wasm-web";
import parserBabel from "prettier/plugins/babel";
// @ts-expect-error
import pluginEstree from "prettier/plugins/estree.mjs";
// @ts-expect-error
import pluginGraphql from "prettier/plugins/graphql.mjs";
// @ts-expect-error
import pluginHtml from "prettier/plugins/html.mjs";
// @ts-expect-error
import pluginMarkdown from "prettier/plugins/markdown.mjs";
// @ts-expect-error
import pluginCss from "prettier/plugins/postcss.mjs";
// @ts-expect-error
import pluginYaml from "prettier/plugins/yaml.mjs";
import * as prettier from "prettier/standalone";
import * as pluginAstro from "prettier-plugin-astro";
// @ts-expect-error
import * as pluginSvelte from "prettier-plugin-svelte/browser";
import {
	ArrowParentheses,
	AttributePosition,
	defaultPlaygroundState,
	Expand,
	IndentStyle,
	OperatorLinebreak,
	type PlaygroundSettings,
	type PrettierOptions,
	type PrettierOutput,
	type ProseWrap,
	type QuoteProperties,
	QuoteStyle,
	Semicolons,
	type TrailingCommas,
} from "@/playground/types.ts";
import {
	isAstroFilename,
	isCssFilename,
	isGraphqlFilename,
	isHtmlFilename,
	isJsonFilename,
	isMarkdownFilename,
	isScssFilename,
	isSvelteFilename,
	isTypeScriptFilename,
	isVueFilename,
	isYamlFilename,
} from "@/playground/utils.ts";

let settings = defaultPlaygroundState.settings;

const originalConsole = {
	log: console.log,
	info: console.info,
	warn: console.warn,
	error: console.error,
};

function postLog(level: "log" | "info" | "warn" | "error", args: unknown[]) {
	try {
		self.postMessage({
			type: "log",
			level,
			message: args.map((a) => {
				try {
					return typeof a === "string" ? a : JSON.stringify(a);
				} catch {
					return String(a);
				}
			}),
		});
	} catch {
		// no-op
	}
}

console.log = (...args: unknown[]) => {
	postLog("log", args);
	originalConsole.log(...args);
};
console.info = (...args: unknown[]) => {
	postLog("info", args);
	originalConsole.info(...args);
};
console.warn = (...args: unknown[]) => {
	postLog("warn", args);
	originalConsole.warn(...args);
};
console.error = (...args: unknown[]) => {
	postLog("error", args);
	originalConsole.error(...args);
};

self.addEventListener("message", async (e) => {
	switch (e.data.type) {
		case "updateSettings": {
			settings = e.data.settings as PlaygroundSettings;
			break;
		}

		case "format": {
			const {
				lineWidth,
				indentStyle,
				indentWidth,
				quoteStyle,
				jsxQuoteStyle,
				quoteProperties,
				trailingCommas: trailingComma,
				semicolons,
				arrowParentheses,
				operatorLinebreak,
				bracketSpacing,
				bracketSameLine,
				attributePosition,
				expand,
				experimentalEmbeddedSnippetsEnabled,
				indentScriptAndStyle,
				whitespaceSensitivity,
				proseWrap,
			} = settings;
			const code = e.data.code as string;
			const filename = e.data.filename as string;

			const prettierOutput = await formatWithPrettier(code, {
				lineWidth,
				indentStyle,
				indentWidth,
				filepath: filename,
				quoteStyle,
				jsxQuoteStyle,
				quoteProperties,
				trailingComma,
				semicolons,
				arrowParentheses,
				operatorLinebreak,
				bracketSpacing,
				bracketSameLine,
				singleAttributePerLine:
					attributePosition === AttributePosition.Multiline,
				expand,
				embeddedLanguageFormatting: experimentalEmbeddedSnippetsEnabled,
				vueIndentScriptAndStyle: indentScriptAndStyle,
				whitespaceSensitivity,
				proseWrap,
			});

			self.postMessage({
				type: "formatted",
				filename,
				prettierOutput,
			});

			break;
		}

		default:
			console.error(`Unknown message ${e.data.type}.`);
	}
});

// Messages that arrive before the listener is added are lost.
self.postMessage({ type: "ready" });

async function formatWithPrettier(
	code: string,
	options: {
		lineWidth: number;
		indentStyle: IndentStyle;
		indentWidth: number;
		filepath: string;
		quoteStyle: QuoteStyle;
		jsxQuoteStyle: QuoteStyle;
		quoteProperties: QuoteProperties;
		trailingComma: TrailingCommas;
		semicolons: Semicolons;
		arrowParentheses: ArrowParentheses;
		operatorLinebreak: OperatorLinebreak;
		bracketSpacing: boolean;
		bracketSameLine: boolean;
		singleAttributePerLine?: boolean;
		expand: Expand;
		embeddedLanguageFormatting: boolean;
		vueIndentScriptAndStyle: boolean;
		whitespaceSensitivity: WhitespaceSensitivity;
		proseWrap: ProseWrap;
	},
): Promise<PrettierOutput> {
	try {
		const prettierOptions: PrettierOptions = {
			useTabs: options.indentStyle === IndentStyle.Tab,
			tabWidth: options.indentWidth,
			printWidth: options.lineWidth,
			filepath: options.filepath,
			plugins: [
				parserBabel,
				pluginAstro,
				pluginCss,
				pluginEstree,
				pluginGraphql,
				pluginHtml,
				pluginMarkdown,
				pluginSvelte,
				pluginYaml,
			],
			parser: getPrettierParser(options.filepath),
			singleQuote: options.quoteStyle === QuoteStyle.Single,
			jsxSingleQuote: options.jsxQuoteStyle === QuoteStyle.Single,
			quoteProps: options.quoteProperties,
			trailingComma: options.trailingComma,
			semi: options.semicolons === Semicolons.Always,
			arrowParens:
				options.arrowParentheses === ArrowParentheses.Always
					? "always"
					: "avoid",
			experimentalOperatorPosition:
				options.operatorLinebreak === OperatorLinebreak.Before
					? "start"
					: "end",
			bracketSpacing: options.bracketSpacing,
			bracketSameLine: options.bracketSameLine,
			singleAttributePerLine: options.singleAttributePerLine ?? false,
			objectWrap: options.expand === Expand.Never ? "collapse" : "preserve",
			embeddedLanguageFormatting: options.embeddedLanguageFormatting
				? "auto"
				: "off",
			vueIndentScriptAndStyle: options.vueIndentScriptAndStyle,
			svelteIndentScriptAndStyle: options.vueIndentScriptAndStyle,
			htmlWhitespaceSensitivity: options.whitespaceSensitivity,
			// Biome only wraps prose in Markdown, while Prettier would also apply it to YAML.
			proseWrap: isMarkdownFilename(options.filepath)
				? options.proseWrap
				: "preserve",
		};

		// @ts-expect-error
		const debug = prettier.__debug;
		const document = await debug.printToDoc(code, prettierOptions);

		// formatDoc must be before prettier.format because prettier.format mutates the document and breaks the ir
		const ir = await debug.formatDoc(document, {
			parser: "babel",
			plugins: [parserBabel, pluginEstree],
		});

		const formattedCode = await prettier.format(code, prettierOptions);

		return {
			type: "SUCCESS",
			code: formattedCode,
			ir,
		};
	} catch (err: unknown) {
		if (err instanceof SyntaxError) {
			return {
				type: "ERROR",
				stack: err.message,
			};
		}
		return {
			type: "ERROR",
			stack: `
			name: ${(err as Error).name}
			message: ${(err as Error).message}
			stack: ${(err as Error).stack ?? ""}
			`,
		};
	}
}

function getPrettierParser(filename: string): string {
	if (isTypeScriptFilename(filename)) {
		return "babel-ts";
	}
	if (isJsonFilename(filename)) {
		return "json";
	}
	if (isCssFilename(filename)) {
		return "css";
	}
	if (isScssFilename(filename)) {
		return "scss";
	}
	if (isGraphqlFilename(filename)) {
		return "graphql";
	}
	if (isHtmlFilename(filename)) {
		return "html";
	}
	if (isVueFilename(filename)) {
		return "vue";
	}
	if (isSvelteFilename(filename)) {
		return "svelte";
	}
	if (isAstroFilename(filename)) {
		return "astro";
	}
	if (isMarkdownFilename(filename)) {
		return "markdown";
	}
	if (isYamlFilename(filename)) {
		return "yaml";
	}
	return "babel";
}
