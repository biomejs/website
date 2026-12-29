import { analyze, BiomeCrash, BiomeError } from "./biome.ts";
import { type PlaygroundError, parseRequest } from "./protocol.ts";

const MAX_REQUEST_BYTES = 256 * 1024;

interface Env {
	RATE_LIMITER: {
		limit(options: { key: string }): Promise<{ success: boolean }>;
	};
}

export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const origin = request.headers.get("origin");
		if (origin === null || !isAllowedOrigin(origin)) {
			return new Response("Forbidden", { status: 403 });
		}

		const response = await handle(request, env);
		response.headers.set("access-control-allow-origin", origin);
		response.headers.set("vary", "Origin");
		return response;
	},
};

/** Only the website and its deploy previews may use this server. */
function isAllowedOrigin(origin: string): boolean {
	return (
		origin === "https://biomejs.dev" ||
		(import.meta.env.DEV && origin === "http://localhost:4321") ||
		/^https:\/\/deploy-preview-\d+--biomejs\.netlify\.app$/.test(origin)
	);
}

async function handle(request: Request, env: Env): Promise<Response> {
	if (request.method === "OPTIONS") {
		return new Response(null, {
			status: 204,
			headers: {
				"access-control-allow-methods": "POST",
				"access-control-allow-headers": "content-type",
				"access-control-max-age": "86400",
			},
		});
	}
	if (request.method !== "POST") {
		return fail(405, "Only POST requests are supported.");
	}

	const { success } = await env.RATE_LIMITER.limit({
		key: request.headers.get("cf-connecting-ip") ?? "",
	});
	if (!success) {
		return fail(429, "Too many requests. Try again in a minute.");
	}

	const body = await readText(request, MAX_REQUEST_BYTES);
	if (body === undefined) {
		return fail(413, "The playground is larger than 256 KB.");
	}
	const playground = parseRequest(body);
	if (playground === undefined) {
		return fail(400, "The request isn't valid.");
	}

	try {
		return Response.json(analyze(playground));
	} catch (error) {
		if (error instanceof BiomeError) {
			return fail(422, error.message);
		}
		if (error instanceof BiomeCrash) {
			return fail(500, "Biome crashed while analysing this code.");
		}
		throw error;
	}
}

function fail(status: number, error: string): Response {
	return Response.json({ error } satisfies PlaygroundError, { status });
}

/** Returns `undefined` if the body is larger than `maxBytes`. */
async function readText(
	request: Request,
	maxBytes: number,
): Promise<string | undefined> {
	const decoder = new TextDecoder();
	let text = "";
	let bytes = 0;
	for await (const chunk of request.body ?? []) {
		bytes += chunk.byteLength;
		if (bytes > maxBytes) {
			return undefined;
		}
		text += decoder.decode(chunk, { stream: true });
	}
	return text + decoder.decode();
}
