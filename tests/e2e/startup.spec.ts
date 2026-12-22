import { expect, test } from "./fixtures";
import type { Page } from "@playwright/test";

/**
 * Перший екран не чекає на Firebase там, де чекати нема чого.
 *
 * SDK важить близько 200 КБ gzip, і кожен гість дивився на заставку, доки він
 * їде. Тут SDK не приїжджає ЗОВСІМ: якщо екран усе одно малюється, він від
 * нього справді не залежить. Третій випадок — зворотний: власник акаунта
 * мусить дочекатися хмарних даних, а не побачити себе гостем.
 */
async function withoutFirebase(page: Page) {
	let blocked = 0;
	await page.route("**/immutable/chunks/*.js", async (route) => {
		const response = await route.fetch();
		const body = await response.text();
		if (!body.includes("FirebaseError"))
			return route.fulfill({ response, body });
		blocked++;
		return route.abort();
	});
	return () => blocked;
}

const remember = (page: Page, items: Record<string, string>) =>
	page.addInitScript((entries) => {
		for (const [key, value] of Object.entries(entries))
			localStorage.setItem(`slovko_${key}`, value);
	}, items);

// Чанки, що ще їдуть, коли тест скінчився, інакше валять увесь прогін.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const SETTINGS = JSON.stringify({ hasCompletedOnboarding: true });

test("новий відвідувач бачить застосунок до приїзду Firebase", async ({
	page,
}) => {
	const blocked = await withoutFirebase(page);
	await page.goto("");
	await expect(page.getByTestId("onboarding-modal")).toBeVisible({
		timeout: 15_000,
	});
	await expect
		.poll(blocked, "SDK ніхто не просив — тест нічого не довів")
		.toBeGreaterThan(0);
});

test("гість, який уже був тут, теж не чекає", async ({ page }) => {
	await remember(page, { settings: SETTINGS, lastSession: "guest" });
	const blocked = await withoutFirebase(page);
	await page.goto("?modal=levels");
	await expect(page.getByTestId("level-topic-modal-panel")).toBeVisible({
		timeout: 15_000,
	});
	await expect.poll(blocked).toBeGreaterThan(0);
});

test("власник акаунта чекає на свої дані", async ({ page }) => {
	await remember(page, { settings: SETTINGS, lastSession: "account" });
	const blocked = await withoutFirebase(page);
	await page.goto("?modal=levels");
	await expect.poll(blocked, { timeout: 15_000 }).toBeGreaterThan(0);
	await page.waitForTimeout(1500);
	await expect(page.getByTestId("level-topic-modal-panel")).toHaveCount(0);
});
