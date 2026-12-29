import {
	type Configuration,
	DiagnosticPrinter,
	type GetSyntaxTreeResult,
	initSync,
	MemoryFileSystem,
	type RuleCategories,
	reset,
	Workspace,
} from "@biomejs/wasm-web";
import wasm from "@biomejs/wasm-web/biome_wasm_bg.wasm";
import type { PlaygroundRequest, PlaygroundResponse } from "./protocol.ts";

declare module "@biomejs/wasm-web" {
	/**
	 * Drops the WASM instance, so that the next `initSync()` creates a new one.
	 * Added by `vite.config.ts`.
	 */
	export function reset(): void;
}

const encoder = new TextEncoder();

const FEATURES = ["debug", "format", "lint", "assist"] as const;

/** Biome panicked or ran out of stack. */
export class BiomeCrash extends Error {}

/** Biome refused the request, for example because of an invalid `biome.json`. */
export class BiomeError extends Error {}

// When Biome crashes, it prints the panic message, which can contain code.
console.error = () => {};

/**
 * Whether the last analysis didn't finish, because Biome crashed or Cloudflare
 * stopped it for using too much CPU time. The WASM instance is unusable then.
 */
let interrupted = false;

/**
 * This must stay synchronous: requests share the WASM instance, so they can't
 * run at the same time.
 */
export function analyze(request: PlaygroundRequest): PlaygroundResponse {
	if (interrupted) {
		reset();
	}
	initSync({ module: wasm });

	interrupted = true;
	try {
		const response = analyzeInNewWorkspace(request);
		interrupted = false;
		return response;
	} catch (error) {
		if (isCrash(error)) {
			throw new BiomeCrash();
		}
		interrupted = false;
		throw new BiomeError(getMessage(error));
	}
}

/**
 * Every request gets its own workspace, so that it can't see other people's code.
 */
function analyzeInNewWorkspace(request: PlaygroundRequest): PlaygroundResponse {
	const filesystem = new MemoryFileSystem();
	const workspace = Workspace.withFileSystem(filesystem);
	let response: PlaygroundResponse;
	try {
		response = analyzeInWorkspace(filesystem, workspace, request);
	} catch (error) {
		try {
			free();
		} catch {
			// After a crash, freeing fails too. The first error is the useful one.
		}
		throw error;
	}
	free();
	return response;

	function free() {
		workspace.free();
		filesystem.free();
	}
}

function analyzeInWorkspace(
	filesystem: MemoryFileSystem,
	workspace: Workspace,
	request: PlaygroundRequest,
): PlaygroundResponse {
	const { files, currentFile } = request;
	const code = files[currentFile]!;
	const path = `/${currentFile}`;
	const fileConfiguration = parseConfiguration(files["biome.json"]);
	const configuration = fileConfiguration ?? request.configuration;

	const { projectKey } = workspace.openProject({
		openUninitialized: true,
		path: "/",
	});
	for (const [filename, content] of Object.entries(files)) {
		filesystem.insert(`/${filename}`, encoder.encode(content));
	}
	workspace.updateSettings({
		projectKey,
		configuration: {
			...configuration,
			plugins: [
				...new Set([
					...(configuration.plugins ?? []),
					...Object.keys(files)
						.filter(isPlugin)
						.map((filename) => `/${filename}`),
				]),
			],
		},
		moduleGraphResolutionKind: "modulesAndTypes",
	});
	workspace.scanProject({
		projectKey,
		scanKind: "project",
		force: true,
		watch: false,
		verbose: false,
	});
	workspace.openFile({
		projectKey,
		path,
		content: { type: "fromServer" },
		persistNodeCache: true,
	});

	const { featuresSupported } = workspace.fileFeatures({
		projectKey,
		path,
		features: [...FEATURES],
		ignoreKind: "ancestors",
	});
	const supports = (feature: (typeof FEATURES)[number]) =>
		featuresSupported[feature] === "supported";

	const categories: RuleCategories = [];
	if (configuration.formatter?.enabled !== false) {
		categories.push("syntax");
	}
	if (configuration.linter?.enabled !== false) {
		categories.push("lint");
	}
	if (configuration.assist?.enabled !== false) {
		categories.push("action");
	}

	return {
		diagnostics: getDiagnostics(),
		formatter: { code: format() },
		fixed: fix(),
		gritQuery: search(),
		views: getViews(),
	};

	function getDiagnostics(): PlaygroundResponse["diagnostics"] {
		if (featuresSupported.debug === "fileNotSupported") {
			// Biome didn't open the file, so it would fail to find it.
			return { console: "", list: [] };
		}
		const { diagnostics } = workspace.pullDiagnostics({
			projectKey,
			path,
			categories,
			only: fileConfiguration ? [] : (request.only ?? []),
			skip: [],
			includeCodeFix: true,
		});
		const printer = new DiagnosticPrinter(path, code);
		for (const diagnostic of diagnostics) {
			printer.print_verbose(diagnostic);
		}
		return {
			console: printer.finish(),
			list: diagnostics.map(({ category, location, message, severity }) => ({
				category,
				location,
				message,
				severity,
			})),
		};
	}

	function format(): string {
		if (!supports("format")) {
			return "Not supported";
		}
		return attempt(
			() => workspace.formatFile({ projectKey, path }).code,
			() => "Can't format with errors",
		);
	}

	function fix(): string {
		const { fixMode = "none", shouldFormat = false } = request;
		if (fixMode === "none") {
			return code;
		}
		const canFix =
			(categories.includes("lint") && supports("lint")) ||
			(categories.includes("action") && supports("assist")) ||
			(shouldFormat && supports("format"));
		if (!canFix) {
			return "Not supported";
		}
		return attempt(
			() =>
				workspace.fixFile({
					projectKey,
					path,
					only: [],
					skip: [],
					ruleCategories: categories,
					shouldFormat,
					fixFileMode: fixMode,
				}).code,
			() => "Can't apply fixes with errors",
		);
	}

	function search(): PlaygroundResponse["gritQuery"] {
		const { gritQuery, searchLanguage = "js" } = request;
		if (!gritQuery) {
			return { matches: [] };
		}
		return attempt(
			() => {
				const { patternId } = workspace.parsePattern({
					pattern: gritQuery,
					defaultLanguage: searchLanguage,
				});
				return attempt(
					() => ({
						matches: workspace.searchPattern({
							projectKey,
							path,
							pattern: patternId,
						}).matches,
					}),
					(message) => ({
						matches: [],
						error: `Failed to search with query: ${message}`,
					}),
				);
			},
			(message) => ({
				matches: [],
				error: `Failed to parse query: ${message}`,
			}),
		);
	}

	function getViews(): PlaygroundResponse["views"] {
		const views: PlaygroundResponse["views"] = {};
		for (const view of new Set(request.views)) {
			switch (view) {
				case "syntax":
					views.syntax = getSyntax();
					break;
				case "formatter-ir":
					views[view] = supports("debug")
						? attempt(
								() => workspace.getFormatterIr({ projectKey, path }),
								() => "Can't format",
							)
						: "Not supported";
					break;
				case "control-flow":
					views[view] = getDebugOutput(() =>
						workspace.getControlFlowGraph({
							projectKey,
							path,
							cursor: request.cursorPosition ?? 0,
						}),
					);
					break;
				case "semantic-model":
					views[view] = getDebugOutput(() =>
						workspace.getSemanticModel({ projectKey, path }),
					);
					break;
				case "types-ir":
					views[view] = getDebugOutput(() =>
						workspace.getTypeInfo({ projectKey, path }),
					);
					break;
				case "types-registered":
					views[view] = getDebugOutput(() =>
						workspace.getRegisteredTypes({ projectKey, path }),
					);
					break;
			}
		}
		return views;
	}

	function getSyntax(): GetSyntaxTreeResult {
		if (!supports("debug")) {
			return { ast: "Not supported", cst: "Not supported" };
		}
		const { ast, cst } = workspace.getSyntaxTree({ projectKey, path });
		// Biome indents with 4 spaces, which is too wide for the playground.
		return { ast: ast.replace(/ {4}/g, "  "), cst };
	}

	function getDebugOutput(getOutput: () => string): string {
		return supports("debug") ? attempt(getOutput, () => "") : "";
	}
}

/** Runs `action`. If Biome returns an error, uses the result of `recover`. */
function attempt<T>(action: () => T, recover: (message: string) => T): T {
	try {
		return action();
	} catch (error) {
		if (isCrash(error)) {
			throw error;
		}
		return recover(getMessage(error));
	}
}

function isCrash(error: unknown): boolean {
	return (
		error instanceof WebAssembly.RuntimeError ||
		// Stack overflow
		error instanceof RangeError
	);
}

function getMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isPlugin(filename: string): boolean {
	return (
		filename.endsWith(".grit") ||
		filename === "plugin.js" ||
		filename === "plugin.ts"
	);
}

function parseConfiguration(
	code: string | undefined,
): Configuration | undefined {
	if (code === undefined) {
		return undefined;
	}
	try {
		return JSON.parse(code) as Configuration;
	} catch {
		return undefined;
	}
}
