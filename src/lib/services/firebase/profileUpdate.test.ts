import { describe, expect, it } from "vitest";
import { ProgressStateSchema } from "../../data/schemas";
import {
	hiddenStats,
	profileFromProgress,
	publicDisplayName,
} from "./profileUpdate";

const progress = (value: Record<string, unknown> = {}) =>
	ProgressStateSchema.parse({ lastUpdated: 1, firstSeenDate: 1, ...value });

describe("публічний профіль", () => {
	it("частина пошти не стає публічним іменем", () => {
		const user = { displayName: null, email: "ivan.petrenko@example.test" };
		expect(publicDisplayName(user)).toBe("User");
	});

	it("довге ім'я вкладається в межу правила: інакше разом із профілем відхилявся б прогрес", () => {
		const user = { displayName: "я".repeat(80), photoURL: "x".repeat(600) };
		const update = profileFromProgress(user, progress());
		expect(update.displayName).toHaveLength(60);
		expect(update.displayNameLower).toHaveLength(60);
		expect(update.photoURL).toBeNull();
	});

	it("точність не вища за сто, навіть коли бали відновлено без спроб", () => {
		const level = { totalCorrect: 9, totalAttempts: 3, bestCorrectStreak: 1 };
		const update = profileFromProgress(
			null,
			progress({
				totalCorrect: 500,
				totalAttempts: 10,
				levelStats: { A1: { ...level, currentCorrectStreak: 0 } },
			}),
		);
		expect(update.accuracy).toBe(100);
		expect(update.level_A1_accuracy).toBe(100);
	});

	it("«Не ділитися» прибирає й збережене, і нове, але не ім'я", () => {
		const update = profileFromProgress({ displayName: "Оля" }, progress());
		const profile = {
			displayName: "Оля",
			privacy: { shareStats: false },
			totalCorrect: 5,
			level_B1_accuracy: 90,
		};
		const hidden = hiddenStats(profile, update);
		expect(hidden).toEqual(
			expect.arrayContaining(["totalCorrect", "level_B1_accuracy", "accuracy"]),
		);
		expect(hidden).not.toContain("displayName");
		expect(hidden).not.toContain("privacy");
	});

	it("без явної відмови нічого не ховається", () => {
		expect(hiddenStats(undefined, { totalCorrect: 1 })).toEqual([]);
		expect(hiddenStats({ privacy: { shareStats: true } })).toEqual([]);
	});
});
