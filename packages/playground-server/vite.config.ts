import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig, type Plugin } from "vite";

/**
 * Makes it possible to replace Biome's WASM instance after a crash. The
 * generated code of `@biomejs/wasm-web` keeps a single instance forever.
 *
 * It also frees objects of the WASM instance when JavaScript collects them. With
 * a new instance, that would free memory that belongs to something else, so this
 * turns it off. `src/biome.ts` frees its objects itself.
 */
function resettableBiome(): Plugin {
	return {
		name: "resettable-biome",
		transform: {
			filter: { id: /\/@biomejs\/wasm-web\/biome_wasm\.js(\?|$)/ },
			handler(code) {
				if (
					!code.includes("let wasmModule, wasm;") ||
					!code.includes("typeof FinalizationRegistry === 'undefined'")
				) {
					this.error(
						"The generated code of @biomejs/wasm-web has changed. Update resettableBiome() in vite.config.ts.",
					);
				}
				return {
					code: `const FinalizationRegistry = undefined;${code}
export function reset() { wasm = undefined; }`,
					map: null,
				};
			},
		},
	};
}

export default defineConfig({
	plugins: [
		resettableBiome(),
		cloudflare({
			// Otherwise, the rate limiter remembers requests of previous runs.
			persistState: false,
		}),
	],
	environments: {
		// Bundling it in advance during development would skip resettableBiome().
		ssr: { optimizeDeps: { exclude: ["@biomejs/wasm-web"] } },
	},
	// The Worker answers CORS requests itself.
	server: { cors: false },
	preview: { cors: false },
});
