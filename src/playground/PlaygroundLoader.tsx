import type { RuleDomainValue } from "@biomejs/wasm-web";
import {
	type Dispatch,
	type SetStateAction,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import Playground from "@/playground/Playground";
import { SERVER_PREVIEW, useServer } from "@/playground/server.ts";
import {
	type ArrowParentheses,
	type AssistAction,
	type AttributePosition,
	defaultPlaygroundState,
	type Expand,
	emptyBiomeOutput,
	emptyPrettierOutput,
	type IndentStyle,
	LANGUAGE,
	type Language,
	type LintRule,
	type OperatorLinebreak,
	type PlaygroundFixMode,
	PlaygroundProblemsTab,
	type PlaygroundSettings,
	type PlaygroundState,
	PlaygroundView,
	type ProseWrap,
	type QuoteProperties,
	type QuoteStyle,
	type RuleDomain,
	type Semicolons,
	type TrailingCommas,
	type WhitespaceSensitivity,
} from "@/playground/types.ts";
import {
	createLocalStorage,
	decodeCode,
	encodeCode,
	getCurrentCode,
	getExtension,
	getFileState,
	guessLanguage,
	normalizeFilename,
} from "@/playground/utils.ts";

function throttle(callback: () => void, delay = 100): () => void {
	const timeout = setTimeout(callback, delay);

	return () => {
		clearTimeout(timeout);
	};
}

function PlaygroundLoader() {
	const [prettierReady, setPrettierReady] = useState(false);
	const [loadRequested, setLoadRequested] = useState(false);
	const [state, setPlaygroundState, resetPlaygroundState] =
		usePlaygroundState();
	const prettierWorkerRef = useRef<Worker | null>(null);
	const server = useServer(state, setPlaygroundState);

	// biome-ignore lint/correctness/useExhaustiveDependencies: dependencies mismatch
	useEffect(() => {
		if (!loadRequested) {
			return;
		}

		prettierWorkerRef.current = new Worker(
			new URL("./workers/prettierWorker", import.meta.url),
			{ type: "module" },
		);

		prettierWorkerRef.current.addEventListener("message", (event) => {
			switch (event.data.type) {
				case "ready": {
					setPrettierReady(true);
					break;
				}

				case "formatted": {
					const { filename, prettierOutput } = event.data;
					setPlaygroundState((state) =>
						state.files[filename] === undefined
							? state
							: {
									...state,
									files: {
										...state.files,
										[filename]: {
											...getFileState(state, filename),
											prettier: prettierOutput,
										},
									},
								},
					);
					break;
				}

				case "log": {
					const { level, message } = event.data as {
						level: "log" | "info" | "warn" | "error";
						message: unknown[];
					};
					switch (level) {
						case "log":
							console.log("[Prettier worker]", ...message);
							break;
						case "info":
							console.info("[Prettier worker]", ...message);
							break;
						case "warn":
							console.warn("[Prettier worker]", ...message);
							break;
						case "error":
							console.error("[Prettier worker]", ...message);
							break;
						default:
							console.log("[Prettier worker]", ...message);
					}
					break;
				}

				default:
					console.error(`Unknown message ${event.data.type}`);
			}
		});

		return () => {
			prettierWorkerRef.current?.terminate();
		};
	}, [loadRequested]);

	// Dispatch updated settings
	// biome-ignore lint/correctness/useExhaustiveDependencies: dependencies mismatch
	useEffect(() => {
		if (!prettierReady) {
			return;
		}

		return throttle(() => {
			prettierWorkerRef.current?.postMessage({
				type: "updateSettings",
				settings: state.settings,
			});

			prettierWorkerRef.current?.postMessage({
				type: "format",
				filename: state.currentFile,
				code: getCurrentCode(state),
			});
		});
	}, [prettierReady, state.settings]);

	// Dispatch updated code to Prettier
	// biome-ignore lint/correctness/useExhaustiveDependencies: dependencies mismatch
	useEffect(() => {
		if (!prettierReady) {
			return;
		}

		return throttle(() => {
			prettierWorkerRef.current?.postMessage({
				type: "format",
				filename: state.currentFile,
				code: getCurrentCode(state),
			});
		});
	}, [prettierReady, state.currentFile, getCurrentCode(state)]);

	const loadPlayground = useCallback(() => {
		setLoadRequested(true);
	}, []);

	return (
		<>
			<Playground
				resetPlaygroundState={resetPlaygroundState}
				setPlaygroundState={setPlaygroundState}
				playgroundState={state}
				onEditorFocus={loadPlayground}
			/>
			{server.error !== undefined && (
				<div className="playground-load-status error" role="alert">
					Biome couldn't run: {server.error}{" "}
					<button type="button" onClick={server.retry}>
						Retry
					</button>
				</div>
			)}
		</>
	);
}

function buildLocation(state: PlaygroundState): string {
	const rawQueryParams: Record<string, unknown> = {
		...state.settings,
	};
	delete rawQueryParams.ruleDomains;

	// Eliminate default values
	const queryStringObj: Record<string, string> = {};
	const hashStringObj: Record<string, string> = {};
	for (const key in rawQueryParams) {
		const defaultValue = String(
			defaultPlaygroundState.settings[key as keyof PlaygroundSettings],
		);
		const rawValue = rawQueryParams[key];
		const value = String(rawValue);

		if (rawValue !== undefined && value !== defaultValue) {
			queryStringObj[key] = value;
		}
	}
	const lastSearchStringObj = { ...queryStringObj };

	if (state.openViews.length > 0) {
		queryStringObj.view = state.openViews.join(",");
	}
	if (state.problemsTab !== defaultPlaygroundState.problemsTab) {
		queryStringObj.problems = state.problemsTab;
	}
	if (state.shouldFormat !== defaultPlaygroundState.shouldFormat) {
		queryStringObj.format = String(state.shouldFormat);
	}
	if (state.fixMode !== defaultPlaygroundState.fixMode) {
		queryStringObj.fix = state.fixMode;
	}
	if (state.comparePrettier !== defaultPlaygroundState.comparePrettier) {
		queryStringObj.prettier = String(state.comparePrettier);
	}
	if (state.comparePrettierIr !== defaultPlaygroundState.comparePrettierIr) {
		queryStringObj.prettierIr = String(state.comparePrettierIr);
	}

	if (state.singleFileMode && Object.keys(state.files).length === 1) {
		// Single file mode
		const code = getCurrentCode(state);
		const language = guessLanguage(state.currentFile);
		const isScript = state.currentFile.endsWith(".cjs");
		if (code || language !== LANGUAGE.TSX || isScript) {
			hashStringObj.code = encodeCode(code);
		}
		if (language !== LANGUAGE.TSX) {
			queryStringObj.language = language;
		}
		if (isScript) {
			queryStringObj.script = "true";
		}
	} else {
		// Populate files
		for (const filename in state.files) {
			const content = state.files[filename]?.content ?? "";
			hashStringObj[`files.${filename}`] = encodeCode(content);
		}
	}
	const gritQuery = getFileState(state, state.currentFile)?.gritQuery;
	if (gritQuery) {
		hashStringObj.gritQuery = gritQuery;
	}

	// handle rule domains
	for (const key in state.settings.ruleDomains) {
		const value = state.settings.ruleDomains[key as RuleDomain];
		if (value !== undefined && value !== "none") {
			queryStringObj[`ruleDomains.${key}`] = value;
			lastSearchStringObj[`ruleDomains.${key}`] = value;
		}
	}

	if (SERVER_PREVIEW !== undefined) {
		queryStringObj.server = SERVER_PREVIEW;
	}

	const queryString = new URLSearchParams(queryStringObj).toString();
	const hashString = new URLSearchParams(hashStringObj).toString();
	lastSearchStore.set(new URLSearchParams(lastSearchStringObj).toString());

	let url = `${window.location.protocol}//${window.location.host}${window.location.pathname}`;
	if (queryString !== "") {
		url += `?${queryString}`;
	}
	if (hashString !== "") {
		url += `#${hashString}`;
	}
	return url;
}

function initState(
	searchParams: URLSearchParams,
	hashParams: URLSearchParams,
	legacyContentParams: URLSearchParams,
): PlaygroundState {
	let singleFileMode = defaultPlaygroundState.singleFileMode;
	let hasFiles = false;
	let files: PlaygroundState["files"] = {};

	const hashHasFiles = [...hashParams.keys()].some((key) =>
		FILE_QUERY_KEY_REGEX.test(key),
	);
	const fileParams = hashHasFiles ? hashParams : legacyContentParams;

	// Populate files. Hash content wins over legacy query-string content.
	for (const [key, value] of fileParams) {
		const match = key.match(FILE_QUERY_KEY_REGEX);
		if (match != null) {
			const filename = normalizeFilename(match[1]!);
			files[filename] = {
				content: decodeCode(value),
				biome: emptyBiomeOutput,
				prettier: emptyPrettierOutput,
			};
			singleFileMode = false;
			hasFiles = true;
		}
	}
	if (!hasFiles) {
		// Single file mode. Read content from the hash first, then legacy query params.
		const encodedCode =
			hashParams.get("code") ?? legacyContentParams.get("code");
		if (encodedCode !== null) {
			const ext = getExtension({
				language: (searchParams.get("language") as Language) ?? LANGUAGE.TSX,
				script: searchParams.get("script") === "true",
			});
			files[`main.${ext}`] = {
				content: decodeCode(encodedCode),
				biome: emptyBiomeOutput,
				prettier: emptyPrettierOutput,
			};
			hasFiles = true;
		}
	}

	const gritQuery =
		hashParams.get("gritQuery") ?? legacyContentParams.get("gritQuery");
	if (gritQuery) {
		const filename = Object.keys(files)[0];
		if (filename !== undefined) {
			files[filename] = {
				...files[filename]!,
				gritQuery,
			};
		}
	}

	if (!hasFiles) {
		files = defaultPlaygroundState.files;
	}

	// handle rule domains
	const ruleDomains = { ...defaultPlaygroundState.settings.ruleDomains };
	const prefixLength = "ruleDomains.".length;
	for (const key of searchParams.keys()) {
		if (key.startsWith("ruleDomains.")) {
			const domain = key.slice(prefixLength) as RuleDomain;
			const value = searchParams.get(key) as RuleDomainValue;
			if (value) {
				ruleDomains[domain] = value;
			}
		}
	}

	return {
		cursorPosition: 0,
		singleFileMode,
		currentFile: Object.keys(files)[0] ?? defaultPlaygroundState.currentFile,
		files,
		shouldFormat: getBooleanParam(
			searchParams,
			"format",
			defaultPlaygroundState.shouldFormat,
		),
		fixMode: getFixMode(searchParams.get("fix")),
		comparePrettier: getBooleanParam(
			searchParams,
			"prettier",
			defaultPlaygroundState.comparePrettier,
		),
		comparePrettierIr: getBooleanParam(
			searchParams,
			"prettierIr",
			defaultPlaygroundState.comparePrettierIr,
		),
		problemsTab: Object.values(PlaygroundProblemsTab).includes(
			searchParams.get("problems") as PlaygroundProblemsTab,
		)
			? (searchParams.get("problems") as PlaygroundProblemsTab)
			: defaultPlaygroundState.problemsTab,
		openViews: parseOpenViews(searchParams.get("view")),
		settings: {
			lineWidth: Number.parseInt(
				searchParams.get("lineWidth") ??
					String(defaultPlaygroundState.settings.lineWidth),
				10,
			),
			indentStyle:
				(searchParams.get("indentStyle") as IndentStyle) ??
				defaultPlaygroundState.settings.indentStyle,
			quoteStyle:
				(searchParams.get("quoteStyle") as QuoteStyle) ??
				defaultPlaygroundState.settings.quoteStyle,
			jsxQuoteStyle:
				(searchParams.get("jsxQuoteStyle") as QuoteStyle) ??
				defaultPlaygroundState.settings.jsxQuoteStyle,
			quoteProperties:
				(searchParams.get("quoteProperties") as QuoteProperties) ??
				defaultPlaygroundState.settings.quoteProperties,
			trailingCommas:
				(searchParams.get("trailingCommas") as TrailingCommas) ??
				// This is kept for backward compatibility
				(searchParams.get("trailingComma") as TrailingCommas) ??
				defaultPlaygroundState.settings.trailingCommas,
			indentWidth: Number.parseInt(
				searchParams.get("indentWidth") ??
					String(defaultPlaygroundState.settings.indentWidth),
				10,
			),
			semicolons:
				(searchParams.get("semicolons") as Semicolons) ??
				defaultPlaygroundState.settings.semicolons,
			arrowParentheses:
				(searchParams.get("arrowParentheses") as ArrowParentheses) ??
				defaultPlaygroundState.settings.arrowParentheses,
			operatorLinebreak:
				(searchParams.get("operatorLinebreak") as OperatorLinebreak) ??
				defaultPlaygroundState.settings.operatorLinebreak,
			attributePosition:
				(searchParams.get("attributePosition") as AttributePosition) ??
				defaultPlaygroundState.settings.attributePosition,
			bracketSpacing: getBooleanParam(
				searchParams,
				"bracketSpacing",
				defaultPlaygroundState.settings.bracketSpacing,
			),
			bracketSameLine: getBooleanParam(
				searchParams,
				"bracketSameLine",
				defaultPlaygroundState.settings.bracketSameLine,
			),
			expand:
				(searchParams.get("expand") as Expand) ??
				defaultPlaygroundState.settings.expand,
			whitespaceSensitivity:
				(searchParams.get("whitespaceSensitivity") as WhitespaceSensitivity) ??
				defaultPlaygroundState.settings.whitespaceSensitivity,
			proseWrap:
				(searchParams.get("proseWrap") as ProseWrap) ??
				defaultPlaygroundState.settings.proseWrap,
			indentScriptAndStyle: getBooleanParam(
				searchParams,
				"indentScriptAndStyle",
				defaultPlaygroundState.settings.indentScriptAndStyle,
			),
			lintRules:
				(searchParams.get("lintRules") as LintRule) ??
				defaultPlaygroundState.settings.lintRules,
			enabledLinting: getBooleanParam(
				searchParams,
				"enabledLinting",
				defaultPlaygroundState.settings.enabledLinting,
			),
			enabledAssist: getBooleanParam(
				searchParams,
				"enabledAssist",
				defaultPlaygroundState.settings.enabledAssist,
			),
			assistActions:
				(searchParams.get("assistActions") as AssistAction) ??
				defaultPlaygroundState.settings.assistActions,
			unsafeParameterDecoratorsEnabled: getBooleanParam(
				searchParams,
				"unsafeParameterDecoratorsEnabled",
				defaultPlaygroundState.settings.unsafeParameterDecoratorsEnabled,
			),
			allowComments: getBooleanParam(
				searchParams,
				"allowComments",
				defaultPlaygroundState.settings.allowComments,
			),
			ruleDomains,
			cssModules: getBooleanParam(
				searchParams,
				"cssModules",
				defaultPlaygroundState.settings.cssModules,
			),
			experimentalEmbeddedSnippetsEnabled: getBooleanParam(
				searchParams,
				"experimentalEmbeddedSnippetsEnabled",
				defaultPlaygroundState.settings.experimentalEmbeddedSnippetsEnabled,
			),
			experimentalFullSupportEnabled: getBooleanParam(
				searchParams,
				"experimentalFullSupportEnabled",
				defaultPlaygroundState.settings.experimentalFullSupportEnabled,
			),
			tailwindDirectives: getBooleanParam(
				searchParams,
				"tailwindDirectives",
				defaultPlaygroundState.settings.tailwindDirectives,
			),
			searchLanguage:
				(searchParams.get("searchLanguage") as
					| "js"
					| "css"
					| "json"
					| undefined) ?? defaultPlaygroundState.settings.searchLanguage,
		},
	};
}

function parseOpenViews(value: string | null): PlaygroundView[] {
	if (!value) return defaultPlaygroundState.openViews;
	const known = Object.values(PlaygroundView);
	const views: PlaygroundView[] = [];
	for (const part of value.split(",")) {
		const view = part as PlaygroundView;
		if (known.includes(view) && !views.includes(view)) views.push(view);
	}
	return views;
}

function getFixMode(value: string | null): PlaygroundFixMode {
	const fixModes: PlaygroundFixMode[] = [
		"none",
		"safeFixes",
		"safeAndUnsafeFixes",
		"applySuppressions",
	];
	return fixModes.includes(value as PlaygroundFixMode)
		? (value as PlaygroundFixMode)
		: defaultPlaygroundState.fixMode;
}

function getBooleanParam(
	searchParams: URLSearchParams,
	key: string,
	defaultValue: boolean,
): boolean {
	const value = searchParams.get(key);
	return value === null ? defaultValue : value === "true";
}

const lastSearchStore = createLocalStorage("last-search");

const FILE_QUERY_KEY_REGEX = /^files\.(.*?)$/;

// Safari/Webkit/JSC/whatever only allows setting a URL 50 times within 30 seconds
// set our maximum update frequency just under that to avoid any chance of hitting it
const URL_UPDATE_THROTTLE = 30000 / 40;

export function usePlaygroundState(): [
	PlaygroundState,
	Dispatch<SetStateAction<PlaygroundState>>,
	() => void,
] {
	const [url, setUrl] = useState(window.location.toString());

	const [playgroundState, setPlaygroundState] = useState(() => {
		const locationSearchParams = new URLSearchParams(window.location.search);
		let settingsSearchParams = locationSearchParams;

		// Default to query of last session to load settings
		if (window.location.search === "") {
			settingsSearchParams = new URLSearchParams(lastSearchStore.get() ?? "");
		}

		return initState(
			settingsSearchParams,
			new URLSearchParams(window.location.hash.slice(1)),
			locationSearchParams,
		);
	});

	function resetPlaygroundState() {
		setPlaygroundState(
			initState(
				new URLSearchParams(),
				new URLSearchParams(),
				new URLSearchParams(),
			),
		);
	}

	useEffect(() => {
		setUrl(buildLocation(playgroundState));
	}, [playgroundState]);

	// Throttle updating of URL
	useEffect(() => {
		const timeout = setTimeout(() => {
			window.history.replaceState({ path: url }, "", url);
		}, URL_UPDATE_THROTTLE);

		return () => {
			clearTimeout(timeout);
		};
	}, [url]);

	return [playgroundState, setPlaygroundState, resetPlaygroundState];
}

export default PlaygroundLoader;
