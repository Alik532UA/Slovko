import { expect, test, type Page } from "./fixtures";

/**
 * E2E-перевірка PWA Slovko проти зібраного сайту:
 *   • воркер реєструється зі scope `/Slovko/` та бере сторінку під керування;
 *   • офлайн відкривається головна, невідомий шлях веде на `/Slovko/`, а
 *     `app-version.json` іде повз кеш;
 *   • маніфест віддає стабільні `id`/`scope`/`start_url`, включно з `maskable`
 *     та `apple-touch-icon.png`.
 */

const SEED_SETTINGS = { hasCompletedOnboarding: true };

async function workerReady(page: Page) {
	await page.waitForFunction(() => "serviceWorker" in navigator);
	const scope = await page.evaluate(async () => {
		const reg = await navigator.serviceWorker.ready;
		return reg.scope;
	});
	expect(new URL(scope).pathname).toBe("/Slovko/");
	await page.reload();
	await expect(page.getByTestId("app-root-container")).toBeVisible({
		timeout: 30_000,
	});
	const controlled = await page.evaluate(
		() => navigator.serviceWorker.controller?.scriptURL ?? null,
	);
	expect(controlled).toContain("/Slovko/service-worker.js");
}

test.beforeEach(async ({ page }) => {
	await page.addInitScript((settings) => {
		localStorage.setItem("slovko_settings", JSON.stringify(settings));
		localStorage.setItem("slovko_interfaceLanguage", "uk");
	}, SEED_SETTINGS);
});

test("воркер реєструється у межах /Slovko/ і бере сторінку під керування", async ({
	page,
}) => {
	await page.goto("");
	await expect(page.getByTestId("app-root-container")).toBeVisible({
		timeout: 30_000,
	});
	await workerReady(page);
});

test("офлайн працює головна, невідома адреса веде на /Slovko/, а app-version.json іде повз кеш", async ({
	page,
	context,
}) => {
	await page.goto("");
	await expect(page.getByTestId("app-root-container")).toBeVisible({
		timeout: 30_000,
	});
	await workerReady(page);

	await context.setOffline(true);
	try {
		await page.goto("");
		await expect(page.getByTestId("app-root-container")).toBeVisible({
			timeout: 30_000,
		});

		await page.goto("unknown-offline-route/");
		await expect(page.getByTestId("app-root-container")).toBeVisible({
			timeout: 30_000,
		});
		expect(new URL(page.url()).pathname).toBe("/Slovko/");

		const versionStatus = await page.evaluate(() =>
			fetch("/Slovko/app-version.json").then(
				() => "online",
				() => "offline",
			),
		);
		expect(versionStatus).toBe("offline");
	} finally {
		await context.setOffline(false);
	}
});

test("маніфест і значки (any, maskable, apple-touch-icon) віддаються коректно", async ({
	request,
}) => {
	const res = await request.get("manifest.json");
	expect(res.ok()).toBe(true);
	const manifest = (await res.json()) as {
		id: string;
		scope: string;
		start_url: string;
		display: string;
		icons: { src: string; sizes: string; purpose: string }[];
	};

	expect(manifest.id).toBe("/Slovko/");
	expect(manifest.scope).toBe("/Slovko/");
	expect(manifest.start_url).toBe("/Slovko/");
	expect(manifest.display).toBe("standalone");
	expect(manifest.icons.some((i) => i.purpose === "any")).toBe(true);
	expect(
		manifest.icons.some(
			(i) => i.purpose === "maskable" && i.sizes === "512x512",
		),
	).toBe(true);

	for (const icon of manifest.icons) {
		const iconPath = icon.src.replace(/^\/Slovko\//, "");
		const imgRes = await request.get(iconPath);
		expect(imgRes.ok(), icon.src).toBe(true);
		expect(imgRes.headers()["content-type"]).toContain("image/png");
	}

	const apple = await request.get("apple-touch-icon.png");
	expect(apple.ok()).toBe(true);
	expect(apple.headers()["content-type"]).toContain("image/png");
});
