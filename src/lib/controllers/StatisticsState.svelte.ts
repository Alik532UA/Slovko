import { localDayKey } from "../utils/dayKey";
import { currentUser } from "../services/firebase/config";
import {
	fetchHistoryDay,
	fetchAllHistory,
	fetchHistoryRange,
} from "../services/firebase/userDataService";
/*
 * Ліниві акцесори до Firebase.
 *
 * SDK піднімається при ПЕРШОМУ зверненні, а не на імпорті цього модуля: інакше
 * будь-який тест, що транзитивно тягне файл, вимагав би бойових ключів, щоб
 * узагалі зібратися (CLOUD-DATABASE-v8 § 10.1).
 */

import { logService } from "../services/logService.svelte";
import { progressStore } from "../controllers/ProgressStore.svelte";
import {
	type DailyActivity,
	type LevelStats,
	DailyActivitySchema,
} from "../data/schemas";

/**
 * StatisticsState — сервіс для роботи з історією активності та прогресом.
 * Використовує Svelte Runes для реактивності, де це необхідно.
 */
class StatisticsStateClass {
	// Реактивні дані для календаря або поточної статистики
	historyCache = $state<Record<string, DailyActivity>>({});
	isLoading = $state(false);
	private readonly MAX_CACHE_SIZE = 60; // Зберігаємо максимум 60 днів у кеші

	/**
	 * Отримати історію активності за діапазон дат (YYYY-MM-DD).
	 */
	async getHistoryByRange(
		startDate: string,
		endDate: string,
	): Promise<DailyActivity[]> {
		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return [];
		const uid = user.uid;
		this.isLoading = true;

		try {
			// Мережа — в `userDataService`: SDK бази не живе в модулі з рунами.
			const entries = await fetchHistoryRange(uid, startDate, endDate);
			const results: DailyActivity[] = [];

			entries.forEach((entry) => {
				try {
					const data = DailyActivitySchema.parse(entry.data);
					results.push(data);
					this.addToCache(data);
				} catch (e) {
					logService.error(
						"stats",
						`Failed to parse history doc ${entry.id}:`,
						e,
					);
				}
			});

			return results;
		} catch (error) {
			logService.error("stats", "Error fetching history range:", error);
			return [];
		} finally {
			this.isLoading = false;
		}
	}

	/**
	 * Додає дані в кеш з контролем розміру
	 */
	private addToCache(data: DailyActivity) {
		this.historyCache[data.date] = data;

		const keys = Object.keys(this.historyCache);
		if (keys.length > this.MAX_CACHE_SIZE) {
			// Видаляємо найстаріший запис (за ключем-датою)
			const oldestKey = keys.sort()[0];
			delete this.historyCache[oldestKey];
		}
	}

	/**
	 * Отримати дані за конкретний день.
	 */
	async getDailyStats(date: string): Promise<DailyActivity | null> {
		if (this.historyCache[date]) return this.historyCache[date];

		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return null;
		const uid = user.uid;

		try {
			const raw = await fetchHistoryDay(uid, date);
			if (raw) {
				const data = DailyActivitySchema.parse(raw);
				this.addToCache(data);
				return data;
			}
			return null;
		} catch (error) {
			logService.error(
				"stats",
				`Error fetching daily stats for ${date}:`,
				error,
			);
			return null;
		}
	}

	/**
	 * Аварійне відновлення статистики з історії.
	 * Просумовує дані з колекції history для відновлення агрегатів у профілі.
	 */
	async recoverProgressFromHistory() {
		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return;
		const uid = user.uid;
		logService.warn("stats", "Starting progress recovery from history...");

		try {
			const days = await fetchAllHistory(uid);
			if (days.length === 0) {
				logService.log("stats", "No history found to recover from.");
				return;
			}

			const recoveredLevelStats: Record<string, LevelStats> = {};
			let totalCorrect = 0;
			let totalAttempts = 0;
			let lastDay = { date: "", correct: 0 };

			days.forEach((entry) => {
				const data = entry.data as DailyActivity;
				totalCorrect += data.totalCorrect || 0;
				totalAttempts += data.totalAttempts || 0;

				if (data.totalCorrect > 0 && entry.id > lastDay.date) {
					lastDay = { date: entry.id, correct: data.totalCorrect };
				}

				if (data.levelStats) {
					for (const [lvl, stats] of Object.entries(data.levelStats)) {
						if (!recoveredLevelStats[lvl]) {
							recoveredLevelStats[lvl] = {
								totalCorrect: 0,
								totalAttempts: 0,
								bestCorrectStreak: 0,
								currentCorrectStreak: 0,
							};
						}
						recoveredLevelStats[lvl].totalCorrect += stats.correct || 0;
						recoveredLevelStats[lvl].totalAttempts += stats.attempts || 0;
					}
				}
			});

			// Оновлюємо локальний стор зі зміненими агрегатами
			const currentProgress = progressStore.value;
			progressStore._internalSet({
				...currentProgress,
				totalCorrect: Math.max(currentProgress.totalCorrect, totalCorrect),
				totalAttempts: Math.max(currentProgress.totalAttempts, totalAttempts),
				// Дата й лічильник дня ходять парою, і новіше місцеве не чіпаємо.
				...(lastDay.date > (currentProgress.lastCorrectDate || "") && {
					lastCorrectDate: lastDay.date,
					dailyCorrect: lastDay.correct,
				}),
				levelStats: this.mergeLevelStats(
					currentProgress.levelStats,
					recoveredLevelStats,
				),
			});

			logService.log(
				"stats",
				`Progress recovered! Total Correct: ${totalCorrect}`,
			);
		} catch (error) {
			logService.error("stats", "Error during progress recovery:", error);
		}
	}

	/**
	 * Відновити кількість активних днів (activeDaysCount) з історії Firestore.
	 */
	async recoverActiveDaysCount(): Promise<number> {
		// Захоплюємо один раз: `currentUser` може змінитися між зверненнями.
		const user = currentUser();
		if (!user) return 0;
		const uid = user.uid;
		logService.warn("stats", "Recovering active days count from history...");

		try {
			const count = (await fetchAllHistory(uid)).length;

			if (count > 0) {
				const currentProgress = progressStore.value;
				progressStore._internalSet({
					...currentProgress,
					activeDaysCount: count,
					isActiveDaysRecovered: true,
				});
				logService.log("stats", `Active days recovered: ${count}`);
			}
			return count;
		} catch (error) {
			logService.error("stats", "Error recovering active days:", error);
			return 0;
		}
	}

	/**
	 * Логіка злиття статистики рівнів (допоміжний метод)
	 */
	private mergeLevelStats(
		local: Record<string, LevelStats>,
		recovered: Record<string, LevelStats>,
	) {
		const merged = { ...local };
		for (const [lvl, r] of Object.entries(recovered)) {
			const l = local[lvl];
			if (!l) {
				merged[lvl] = r;
			} else {
				// Вибираємо об'єкт з більшим прогресом (VULN_08)
				if (r.totalCorrect > l.totalCorrect) {
					merged[lvl] = {
						...l,
						totalCorrect: r.totalCorrect,
						totalAttempts: r.totalAttempts,
						bestCorrectStreak: Math.max(
							l.bestCorrectStreak,
							r.bestCorrectStreak,
						),
					};
				}
			}
		}
		return merged;
	}

	/**
	 * Підготувати дані для "Heatmap" активності.
	 * Повертає масив документів за період, відфільтрований та нормалізований.
	 */
	async getActivityHeatmap(
		days: number = 365,
	): Promise<{ date: string; count: number; level: number }[]> {
		const end = new Date();
		// Саме нереактивна: це локальна арифметика дат усередині async-методу, а
		// не стан. `SvelteDate` тут дав би підписку, яку ніхто не читає, — і
		// реактивність, якої від функції ніхто не чекає.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const start = new Date();
		start.setDate(end.getDate() - days);

		const startDateStr = localDayKey(start);
		const endDateStr = localDayKey(end);

		const history = await this.getHistoryByRange(startDateStr, endDateStr);

		return history.map((day) => {
			const count = day.totalCorrect || 0;
			// Визначаємо рівень інтенсивності (0-4)
			let level = 0;
			if (count > 0 && count < 10) level = 1;
			else if (count >= 10 && count < 30) level = 2;
			else if (count >= 30 && count < 60) level = 3;
			else if (count >= 60) level = 4;

			return {
				date: day.date,
				count,
				level,
			};
		});
	}

	/**
	 * Очистити кеш (наприклад, при логауті)
	 */
	clearCache() {
		this.historyCache = {};
	}
}

export const statisticsState = new StatisticsStateClass();
