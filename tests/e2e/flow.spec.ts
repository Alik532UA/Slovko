import { expect, test } from "./fixtures";
import { waitForAnimationsToSettle } from "./settled";

const SEED_SETTINGS = { hasCompletedOnboarding: true };

test.beforeEach(async ({ page }) => {
	await page.addInitScript((settings) => {
		localStorage.setItem("slovko_settings", JSON.stringify(settings));
	}, SEED_SETTINGS);
});

test("у виборі режиму є Потік із вкладками Часи, Фрази, Плейлісти та Багато фраз", async ({
	page,
}) => {
	await page.goto("?modal=levels");
	await expect(page.getByTestId("level-topic-modal-panel")).toBeVisible({
		timeout: 30_000,
	});
	await waitForAnimationsToSettle(page);

	await expect(page.getByTestId("btn-match")).toBeVisible();
	await expect(page.getByTestId("btn-swipe")).toBeVisible();
	await expect(page.getByTestId("btn-flow")).toBeVisible();

	await page.getByTestId("btn-flow").click();

	await expect(page.getByTestId("tab-tenses")).toBeVisible();
	await expect(page.getByTestId("tab-phrases")).toBeVisible();
	await expect(page.getByTestId("tab-playlists")).toBeVisible();
	await expect(page.getByTestId("tab-levels")).toHaveCount(0);
	await expect(page.getByTestId("tab-topics")).toHaveCount(0);

	await expect(page.getByTestId("tense-qty-many")).not.toHaveAttribute(
		"aria-disabled",
		"true",
	);

	await page.getByTestId("tense-qty-many").click();
	await expect(page.getByTestId("tense-qty-many")).toHaveClass(/\bactive\b/);

	await page.getByTestId("btn-match").click();
	await expect(page.getByTestId("tense-qty-many")).toHaveAttribute(
		"aria-disabled",
		"true",
	);
	await expect(page.getByTestId("tense-qty-many")).not.toHaveClass(
		/\bactive\b/,
	);
	await expect(page.getByTestId("tense-qty-3")).toHaveClass(/\bactive\b/);
});

test("режим Потік: 2-фазна картка, розкриття, підсумок та продовження", async ({
	page,
}) => {
	await page.goto(
		"?interaction=flow&mode=tenses&tense=present_simple&qty=many",
	);
	await expect(page.getByTestId("flow-board-container")).toBeVisible({
		timeout: 30_000,
	});
	await waitForAnimationsToSettle(page);

	await expect(page.getByTestId("flow-controls-toolbar")).toBeVisible();
	await expect(page.getByTestId("flow-prompt-text")).toBeVisible();
	await expect(page.getByTestId("flow-visualize-hint")).toBeVisible();
	await expect(page.getByTestId("flow-visualize-hint")).toContainText(
		/Українська|English|Deutsch|Nederlands|Polski|Ελληνικά|Qırımtatarca/,
	);
	await expect(page.getByTestId("flow-answer-text")).toHaveCount(0);

	await page.getByTestId("flow-reveal-btn").click();

	await expect(page.getByTestId("flow-answer-text")).toBeVisible();
	await expect(page.getByTestId("flow-speak-answer-btn")).toBeVisible();
	await expect(page.getByTestId("flow-save-extra-btn")).toBeVisible();
	await expect(page.getByTestId("flow-repeat-btn")).toBeVisible();
	await expect(page.getByTestId("flow-know-btn")).toBeVisible();

	const saveBtn = page.getByTestId("flow-save-extra-btn");
	await saveBtn.click();
	await expect(saveBtn).toHaveAttribute("aria-pressed", "true");
	await saveBtn.click();
	await expect(saveBtn).toHaveAttribute("aria-pressed", "false");

	await page.getByTestId("flow-know-btn").click();
	await expect(page.getByTestId("flow-session-count")).toHaveText("1/1");

	await page.getByTestId("flow-finish-btn").click();
	await expect(page.getByTestId("flow-summary-card")).toBeVisible();

	await page.getByTestId("flow-extend-btn").click();
	await expect(page.getByTestId("flow-card")).toBeVisible();
});

test("інтерлівінг 2+ часів приховує назву часу до розкриття відповіді", async ({
	page,
}) => {
	await page.goto(
		"?interaction=flow&mode=tenses&tense=present_simple,past_simple",
	);
	await expect(page.getByTestId("flow-board-container")).toBeVisible({
		timeout: 30_000,
	});
	await waitForAnimationsToSettle(page);

	const badge = page.getByTestId("flow-grammar-badge");
	await expect(badge).toBeVisible();
	await expect(badge).not.toContainText(/Present Simple|Past Simple/);

	await page.getByTestId("flow-reveal-btn").click();
	await expect(badge).toContainText(/Present Simple|Past Simple/);
});
