import { bindings, defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "biome-wasm",
		entrypoint: "src/index.ts",
		compatibilityDate: "2026-12-01",
		workersDev: true,
		previewUrls: true,
		// Requests contain people's code, so nothing about them is logged.
		observability: { enabled: false },
		limits: { cpuMs: 5000 },
		env: {
			RATE_LIMITER: bindings.rateLimit({
				namespace: "1001",
				// Per IP address. Typing without pause sends about 200 requests a minute.
				simple: { limit: 300, period: 60 },
			}),
		},
	},
});
