import { expect, type Page, test } from "@playwright/test";

const SERVER = "http://localhost:5173/";

async function openPlayground(page: Page, code: string, search = "") {
	const encoded = Buffer.from(code, "utf16le").toString("base64");
	await page.goto(
		`/playground${search}#${new URLSearchParams({ code: encoded })}`,
	);
}

function output(page: Page) {
	return page.getByTestId("biome-output").getByRole("textbox");
}

test("runs Biome as soon as the page opens, without downloading it", async ({
	page,
}) => {
	const wasmRequests: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("biome_wasm_bg")) {
			wasmRequests.push(request.url());
		}
	});

	await openPlayground(page, "debugger;let a  = 'x'");
	await expect(output(page)).toContainText('let a = "x";');
	await expect(page.getByText("lint/suspicious/noDebugger")).toBeVisible();
	await expect(page.locator(".playground-load-status")).toHaveCount(0);

	// Prettier still runs in the browser, once the editor has had focus.
	await page.getByTestId("editor").getByRole("textbox").focus();
	await page.getByLabel("Compare Prettier").check();
	await expect(
		page.getByTestId("prettier-output").getByRole("textbox"),
	).toContainText('let a = "x";');
	expect(wasmRequests).toEqual([]);
});

test("requests debug output only while its view is open", async ({ page }) => {
	const views: string[][] = [];
	page.on("request", (request) => {
		if (request.url() === SERVER && request.method() === "POST") {
			views.push(request.postDataJSON().views);
		}
	});

	await openPlayground(page, "foo()");
	await expect(output(page)).toContainText("foo();");
	expect(views).toEqual([[]]);

	await page.getByRole("button", { name: "Internals" }).click();
	await page.getByRole("button", { name: "Syntax tree", exact: true }).click();
	await expect(page.getByText("JsModule").first()).toBeVisible();
	expect(views).toEqual([[], ["syntax"]]);
});

test("offers to retry when the server is down", async ({ page }) => {
	await page.route(SERVER, (route) => route.abort());
	await openPlayground(page, "foo()");
	const alert = page.locator(".playground-load-status.error");
	await expect(alert).toBeVisible();

	await page.unroute(SERVER);
	await alert.getByRole("button", { name: "Retry" }).click();
	await expect(output(page)).toContainText("foo();");
	await expect(alert).toHaveCount(0);
});

test("uses the preview server of a pull request", async ({ page }) => {
	// Without `PUBLIC_PLAYGROUND_SERVER`, previews are named after localhost.
	const preview = "http://pr-12-localhost:5173/";
	const requests: string[] = [];
	await page.route(preview, async (route) => {
		requests.push(route.request().method());
		// Firefox passes on the `Host` header, which the server would reject.
		const { host: _, ...headers } = route.request().headers();
		await route.fulfill({
			response: await route.fetch({ url: SERVER, headers }),
		});
	});
	await openPlayground(page, "foo()", "?server=pr-12");

	await expect(output(page)).toContainText("foo();");
	expect(requests).toContain("POST");
	await expect(page).toHaveURL(/[?&]server=pr-12(&|#|$)/);
});
