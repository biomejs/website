import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { type PreviewServer, preview } from "vite";
import type { PlaygroundError, PlaygroundResponse } from "../src/protocol.ts";

const ORIGIN = "https://biomejs.dev";

let server: PreviewServer;
let url: string;

before(async () => {
	server = await preview({
		root: fileURLToPath(new URL("..", import.meta.url)),
		preview: { port: 0 },
		logLevel: "error",
	});
	url = server.resolvedUrls!.local[0]!;
});

after(async () => {
	await server?.close();
});

function send(body: unknown, headers: Record<string, string> = {}) {
	return fetch(url, {
		method: "POST",
		headers: { origin: ORIGIN, "content-type": "application/json", ...headers },
		body: typeof body === "string" ? body : JSON.stringify(body),
	});
}

async function analyze(
	overrides: Record<string, unknown>,
): Promise<PlaygroundResponse> {
	const response = await send(playground(overrides));
	assert.equal(response.status, 200);
	return (await response.json()) as PlaygroundResponse;
}

function rules(output: PlaygroundResponse) {
	return output.diagnostics.list.map((diagnostic) => diagnostic.category);
}

function playground(overrides: Record<string, unknown> = {}) {
	return {
		files: { "main.ts": "const a = 1" },
		currentFile: "main.ts",
		configuration: {},
		...overrides,
	};
}

test("formats and lints the current file", async () => {
	const output = await analyze({
		files: { "main.ts": "debugger;let a  = 'x'" },
	});
	assert.equal(output.formatter.code, 'debugger;\nlet a = "x";\n');
	assert.ok(rules(output).includes("lint/suspicious/noDebugger"));
	assert.match(output.diagnostics.console, /noDebugger/);
});

for (const origin of [
	"https://biomejs.dev",
	"https://deploy-preview-4860--biomejs.netlify.app",
]) {
	test(`accepts requests from ${origin}`, async () => {
		const preflight = await fetch(url, {
			method: "OPTIONS",
			headers: { origin, "access-control-request-method": "POST" },
		});
		assert.equal(preflight.status, 204);
		assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
		assert.equal(
			preflight.headers.get("access-control-allow-headers"),
			"content-type",
		);

		const response = await send(playground(), { origin });
		assert.equal(response.status, 200);
		assert.equal(response.headers.get("access-control-allow-origin"), origin);
		assert.equal(response.headers.get("vary"), "Origin");
		await response.arrayBuffer();
	});
}

for (const origin of [
	"https://example.com",
	"https://biomejs.dev.example.com",
	"https://deploy-preview-1--other.netlify.app",
	"https://deploy-preview-1--biomejs.netlify.app.example.com",
	"http://biomejs.dev",
	// Only `cf dev` accepts this one.
	"http://localhost:4321",
	"null",
]) {
	test(`rejects requests from ${origin}`, async () => {
		const response = await send(playground(), { origin });
		assert.equal(response.status, 403);
		assert.equal(response.headers.get("access-control-allow-origin"), null);
	});
}

test("rejects requests without an origin", async () => {
	const response = await fetch(url, {
		method: "POST",
		body: JSON.stringify(playground()),
	});
	assert.equal(response.status, 403);
});

test("rejects other methods", async () => {
	const response = await fetch(url, {
		headers: { origin: ORIGIN },
	});
	assert.equal(response.status, 405);
});

test("rejects requests larger than 256 KB", async () => {
	const response = await send(
		playground({ files: { "main.ts": `// ${"a".repeat(256 * 1024)}` } }),
	);
	assert.equal(response.status, 413);
	assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
});

for (const [description, body] of [
	["invalid JSON", "{"],
	["a body that isn't an object", "null"],
	["files that aren't text", playground({ files: { "main.ts": 1 } })],
	["a missing current file", playground({ currentFile: "other.ts" })],
	[
		"a current file that only exists on Object.prototype",
		playground({ currentFile: "constructor" }),
	],
	["a missing configuration", playground({ configuration: undefined })],
	["rules that aren't a list", playground({ only: "noDebugger" })],
	["a fix mode that isn't text", playground({ fixMode: 1 })],
	["a formatting choice that isn't a boolean", playground({ shouldFormat: 1 })],
	["a GritQL query that isn't text", playground({ gritQuery: 1 })],
	["a search language that isn't text", playground({ searchLanguage: 1 })],
	["views that aren't a list", playground({ views: 5 })],
	["a cursor that isn't a number", playground({ cursorPosition: "1" })],
	["a fix mode that Biome doesn't have", playground({ fixMode: "all" })],
	[
		"a search language that Biome doesn't have",
		playground({ searchLanguage: "rust" }),
	],
	["a view that the playground doesn't have", playground({ views: ["ast"] })],
	["a negative cursor", playground({ cursorPosition: -1 })],
	["a cursor between characters", playground({ cursorPosition: 1.5 })],
] as const) {
	test(`rejects ${description}`, async () => {
		const response = await send(body);
		assert.equal(response.status, 400);
		assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
	});
}

test("lists only the parts of diagnostics that the playground shows", async () => {
	const output = await analyze({ files: { "main.ts": "debugger" } });
	assert.deepEqual(Object.keys(output.diagnostics.list[0]!).sort(), [
		"category",
		"location",
		"message",
		"severity",
	]);
	assert.deepEqual(output.diagnostics.list[0]!.location.span, [0, 8]);
});

test("uses the configuration", async () => {
	const output = await analyze({
		files: { "main.ts": "debugger; let a = 'x'" },
		configuration: {
			linter: { enabled: false },
			javascript: { formatter: { quoteStyle: "single" } },
		},
	});
	assert.equal(output.formatter.code, "debugger;\nlet a = 'x';\n");
	assert.deepEqual(rules(output), []);
});

test("prefers a biome.json file over the configuration", async () => {
	const output = await analyze({
		files: {
			"main.ts": "let a = 'x'",
			"biome.json":
				'{ "javascript": { "formatter": { "semicolons": "asNeeded" } } }',
		},
		configuration: { javascript: { formatter: { quoteStyle: "single" } } },
	});
	assert.equal(output.formatter.code, 'let a = "x"\n');
});

test("uses the configuration while biome.json isn't valid JSON", async () => {
	const output = await analyze({
		files: { "main.ts": "let a = 'x'", "biome.json": "{" },
		configuration: { javascript: { formatter: { quoteStyle: "single" } } },
	});
	assert.equal(output.formatter.code, "let a = 'x';\n");
});

test("explains why Biome can't use a biome.json file", async () => {
	const response = await send(
		playground({
			files: { "main.ts": "let a", "biome.json": '{ "linter": 1 }' },
		}),
	);
	assert.equal(response.status, 422);
	const { error } = (await response.json()) as PlaygroundError;
	assert.ok(error.length > 0);
});

test("runs only the selected rules", async () => {
	const files = { "main.ts": "debugger; var a = 1; a == 2;" };
	assert.ok(rules(await analyze({ files })).length > 1);
	assert.deepEqual(
		rules(await analyze({ files, only: ["suspicious/noDebugger"] })),
		["lint/suspicious/noDebugger"],
	);
});

test("applies fixes when asked", async () => {
	const files = { "main.ts": "if (a) { debugger }" };
	assert.equal((await analyze({ files })).fixed, files["main.ts"]);
	assert.equal(
		(
			await analyze({
				files,
				fixMode: "safeAndUnsafeFixes",
				shouldFormat: true,
			})
		).fixed,
		"if (a) {\n}\n",
	);
});

test("finds GritQL matches", async () => {
	const output = await analyze({
		files: { "main.ts": "foo(); console.log(1);" },
		gritQuery: "`console.log($_)`",
		searchLanguage: "js",
	});
	assert.deepEqual(output.gritQuery, { matches: [[7, 21]] });
});

test("reports GritQL errors", async () => {
	const output = await analyze({ gritQuery: "`", searchLanguage: "js" });
	assert.deepEqual(output.gritQuery.matches, []);
	assert.match(output.gritQuery.error ?? "", /^Failed to parse query: ./);
});

test("runs the playground's GritQL plugins", async () => {
	const output = await analyze({
		files: {
			"main.ts": "foo();",
			"no-foo.grit":
				'`foo()` as $call where { register_diagnostic(span = $call, message = "No foo!") }',
		},
	});
	assert.match(output.diagnostics.console, /No foo!/);
});

test("returns debug output only for the requested views", async () => {
	const files = { "main.ts": "function f() { return 1 }" };
	assert.deepEqual((await analyze({ files })).views, {});

	const { views } = await analyze({
		files,
		cursorPosition: 18,
		views: [
			"syntax",
			"formatter-ir",
			"control-flow",
			"semantic-model",
			"types-ir",
			"types-registered",
		],
	});
	assert.match(views.syntax?.ast ?? "", /JsFunctionDeclaration/);
	assert.match(views.syntax?.ast ?? "", /^JsModule \{\n {2}\w/);
	assert.match(views.syntax?.cst ?? "", /JS_FUNCTION_DECLARATION/);
	assert.match(views["formatter-ir"] ?? "", /hard_line_break/);
	assert.match(views["control-flow"] ?? "", /flowchart/);
	for (const view of [
		"semantic-model",
		"types-ir",
		"types-registered",
	] as const) {
		assert.equal(typeof views[view], "string");
	}
});

test("handles files that Biome doesn't support", async () => {
	const output = await analyze({
		files: { "notes.txt": "hello" },
		currentFile: "notes.txt",
		views: ["syntax"],
	});
	assert.equal(output.formatter.code, "Not supported");
	assert.deepEqual(output.views.syntax, {
		ast: "Not supported",
		cst: "Not supported",
	});
});

test("never shows one request's files to another", async () => {
	const files = {
		"main.ts": 'import { secret } from "./secret.ts"; secret;',
	};
	const only = ["correctness/noUnresolvedImports"];
	const configuration = {
		linter: { rules: { correctness: { noUnresolvedImports: "error" } } },
	};
	const unresolved = ["lint/correctness/noUnresolvedImports"];

	assert.deepEqual(
		rules(await analyze({ files, only, configuration })),
		unresolved,
	);
	assert.deepEqual(
		rules(
			await analyze({
				files: { ...files, "secret.ts": "export const secret = 1;" },
				only,
				configuration,
			}),
		),
		[],
	);
	assert.deepEqual(
		rules(await analyze({ files, only, configuration })),
		unresolved,
	);
});

test("recovers after Biome crashes", async () => {
	const depth = 60_000;
	const response = await send(
		playground({
			files: { "main.ts": "(".repeat(depth) + ")".repeat(depth) },
		}),
	);
	assert.equal(response.status, 500);
	assert.equal(response.headers.get("access-control-allow-origin"), ORIGIN);
	assert.deepEqual(await response.json(), {
		error: "Biome crashed while analysing this code.",
	});

	const output = await analyze({});
	assert.equal(output.formatter.code, "const a = 1;\n");
});

test("limits the number of requests per person", async () => {
	const statuses = new Set<number>();
	const flood = { "cf-connecting-ip": "203.0.113.1" };
	for (let i = 0; i <= 300; i++) {
		const response = await send(playground(), flood);
		statuses.add(response.status);
		await response.arrayBuffer();
	}
	assert.deepEqual([...statuses], [200, 429]);

	const other = await send(playground(), { "cf-connecting-ip": "203.0.113.2" });
	assert.equal(other.status, 200);
});
