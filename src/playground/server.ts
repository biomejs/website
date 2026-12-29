import type { AnalyzerSelector } from "@biomejs/wasm-web";
import type {
	PlaygroundError,
	PlaygroundRequest,
	PlaygroundResponse,
	View,
} from "playground-server";
import {
	type Dispatch,
	type SetStateAction,
	useCallback,
	useEffect,
	useState,
} from "react";
import {
	createBiomeConfiguration,
	getOnlyRules,
} from "@/playground/configuration.ts";
import {
	type BiomeOutput,
	type PlaygroundState,
	PlaygroundView,
} from "@/playground/types.ts";
import { getCurrentCode, getFileState } from "@/playground/utils.ts";

const server = new URLSearchParams(window.location.search).get("server");

/**
 * The preview server of a pull request, such as `pr-12`, deployed by
 * `.github/workflows/playground-server.yaml`. Only its name can be chosen, so
 * a link can't send the code anywhere else.
 */
export const SERVER_PREVIEW = server?.match(/^pr-\d+$/) ? server : undefined;

const SERVER_URL = new URL(
	import.meta.env.PUBLIC_PLAYGROUND_SERVER ?? "http://localhost:5173/",
);
if (SERVER_PREVIEW !== undefined) {
	SERVER_URL.hostname = `${SERVER_PREVIEW}-${SERVER_URL.hostname}`;
}

const DELAY = 300;

/** Runs Biome on the server each time something that affects its output changes. */
export function useServer(
	state: PlaygroundState,
	setPlaygroundState: Dispatch<SetStateAction<PlaygroundState>>,
) {
	const [error, setError] = useState<string>();
	const [attempt, setAttempt] = useState(0);
	const retry = useCallback(() => {
		setError(undefined);
		setAttempt((attempt) => attempt + 1);
	}, []);

	const filename = state.currentFile;
	const body = JSON.stringify(createRequest(state));

	// biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` sends the same request again
	useEffect(() => {
		const controller = new AbortController();
		const timeout = setTimeout(async () => {
			try {
				const biome = await send(body, controller.signal);
				setPlaygroundState((state) =>
					state.files[filename] === undefined
						? state
						: {
								...state,
								files: {
									...state.files,
									[filename]: { ...getFileState(state, filename), biome },
								},
							},
				);
				setError(undefined);
			} catch (error) {
				if (!controller.signal.aborted) {
					setError(error instanceof Error ? error.message : String(error));
				}
			}
		}, DELAY);

		return () => {
			clearTimeout(timeout);
			controller.abort();
		};
	}, [body, filename, attempt, setPlaygroundState]);

	return { error, retry };
}

function createRequest(state: PlaygroundState): PlaygroundRequest {
	const { currentFile, settings, openViews } = state;
	const views = openViews.filter(
		(view): view is View => view !== PlaygroundView.GritQL,
	);

	const request: PlaygroundRequest = {
		files: { [currentFile]: getCurrentCode(state) },
		currentFile,
		configuration: createBiomeConfiguration(settings),
		only: getOnlyRules(
			settings.lintRules,
			settings.assistActions,
		) as AnalyzerSelector[],
		fixMode: state.fixMode,
		shouldFormat: state.shouldFormat,
		gritQuery: getFileState(state, currentFile).gritQuery ?? "",
		searchLanguage: settings.searchLanguage,
		views,
	};
	for (const [filename, file] of Object.entries(state.files)) {
		request.files[filename] = file?.content ?? "";
	}
	// Otherwise, moving the cursor would send a request for nothing.
	if (views.includes(PlaygroundView.ControlFlow)) {
		request.cursorPosition = state.cursorPosition;
	}
	return request;
}

async function send(body: string, signal: AbortSignal): Promise<BiomeOutput> {
	const response = await fetch(SERVER_URL, { method: "POST", body, signal });
	if (!response.ok) {
		throw new Error(((await response.json()) as PlaygroundError).error);
	}

	const { diagnostics, formatter, fixed, gritQuery, views } =
		(await response.json()) as PlaygroundResponse;
	return {
		syntax: views.syntax ?? { ast: "", cst: "" },
		diagnostics,
		formatter: { code: formatter.code, ir: views["formatter-ir"] ?? "" },
		analysis: {
			controlFlowGraph: views["control-flow"] ?? "",
			semanticModel: views["semantic-model"] ?? "",
			fixed,
		},
		types: {
			ir: views["types-ir"] ?? "",
			registered: views["types-registered"] ?? "",
		},
		gritQuery: { matches: gritQuery.matches, error: gritQuery.error },
	};
}
