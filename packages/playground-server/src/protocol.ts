import type {
	Configuration,
	Diagnostic,
	FixFileMode,
	GetSyntaxTreeResult,
	SearchLanguage,
} from "@biomejs/wasm-web";
import * as z from "zod/mini";

/** Debug output that is only computed on request, because it's slow and large. */
const View = z.enum([
	"syntax",
	"formatter-ir",
	"control-flow",
	"semantic-model",
	"types-ir",
	"types-registered",
]);
export type View = z.infer<typeof View>;

const PlaygroundRequest = z
	.object({
		/** The content of every file in the playground, by filename. */
		files: z.record(z.string(), z.string()),
		currentFile: z.string(),
		/**
		 * Ignored when the playground has a `biome.json` with valid JSON. Biome
		 * checks the rest.
		 */
		configuration: z.custom<Configuration>(
			(value) =>
				typeof value === "object" && value !== null && !Array.isArray(value),
		),
		/** The only rules to run. Ignored in the same case as `configuration`. */
		only: z.optional(z.array(z.string())),
		fixMode: z.optional(
			z.enum([
				"none",
				"safeFixes",
				"safeAndUnsafeFixes",
				"applySuppressions",
			] satisfies ("none" | FixFileMode)[]),
		),
		/** Whether to format the fixed code. */
		shouldFormat: z.optional(z.boolean()),
		gritQuery: z.optional(z.string()),
		searchLanguage: z.optional(
			z.enum(["css", "js", "json"] satisfies SearchLanguage[]),
		),
		views: z.optional(z.array(View)),
		/** Selects the function shown in the control flow view. */
		cursorPosition: z.optional(z.int().check(z.nonnegative())),
	})
	.check(
		z.refine(({ files, currentFile }) => Object.hasOwn(files, currentFile)),
	);
export type PlaygroundRequest = z.infer<typeof PlaygroundRequest>;

/** The details are left out because they're large. `console` contains them. */
export interface ListedDiagnostic
	extends Pick<Diagnostic, "location" | "message" | "severity"> {
	category?: Diagnostic["category"] | undefined;
}

export interface PlaygroundResponse {
	diagnostics: {
		console: string;
		list: ListedDiagnostic[];
	};
	formatter: {
		code: string;
	};
	/** The code with fixes applied. */
	fixed: string;
	gritQuery: {
		matches: [number, number][];
		error?: string;
	};
	views: { syntax?: GetSyntaxTreeResult } & {
		[V in Exclude<View, "syntax">]?: string;
	};
}

export interface PlaygroundError {
	error: string;
}

/** Returns `undefined` if the request isn't valid. */
export function parseRequest(body: string): PlaygroundRequest | undefined {
	let request: unknown;
	try {
		request = JSON.parse(body);
	} catch {
		return undefined;
	}
	return PlaygroundRequest.safeParse(request).data;
}
