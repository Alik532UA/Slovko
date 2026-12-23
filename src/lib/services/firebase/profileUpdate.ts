import type { ProgressState } from "../../data/schemas";

/** Межа `displayName` у правилі `profiles/{uid}`. */
const MAX_NAME = 60;

/**
 * Публічне ім'я. Частина пошти до `@` сюди не йде: профіль читає кожен, хто
 * увійшов, а це половина адреси людини.
 */
export function publicDisplayName(
	user: { displayName?: string | null } | null,
): string {
	return user?.displayName?.trim().slice(0, MAX_NAME) || "User";
}

/** Відсоток у межах, які приймає правило: відновлені бали дають і понад сто. */
function percent(correct: number, attempts: number): number {
	if (attempts <= 0) return 0;
	return Math.min(100, Math.max(0, Math.round((correct / attempts) * 100)));
}

/**
 * Поля публічного профілю, що походять із прогресу.
 *
 * Усе тут мусить проходити правило `profiles/{uid}`: профіль їде в одному батчі
 * з прогресом, тож одне погане поле відхиляло б і сам прогрес — мовчки й щоразу.
 */
export function profileFromProgress(
	user: {
		displayName?: string | null;
		photoURL?: string | null;
		isAnonymous?: boolean;
	} | null,
	progress: ProgressState,
): Record<string, string | number | boolean | null> {
	const displayName = publicDisplayName(user);
	const photoURL = user?.photoURL || null;
	const update: Record<string, string | number | boolean | null> = {
		displayName,
		displayNameLower: displayName.toLowerCase().slice(0, MAX_NAME),
		photoURL: photoURL && photoURL.length <= 512 ? photoURL : null,
		isAnonymous: user?.isAnonymous || false,
		totalCorrect: progress.totalCorrect,
		totalAttempts: progress.totalAttempts,
		bestStreak: progress.bestStreak,
		bestCorrectStreak: progress.bestCorrectStreak,
		accuracy: percent(progress.totalCorrect, progress.totalAttempts || 1),
		activeDaysCount: progress.activeDaysCount || 0,
	};
	for (const [lvl, stats] of Object.entries(progress.levelStats)) {
		update[`level_${lvl}_totalCorrect`] = stats.totalCorrect;
		update[`level_${lvl}_bestCorrectStreak`] = stats.bestCorrectStreak;
		update[`level_${lvl}_accuracy`] = percent(
			stats.totalCorrect,
			stats.totalAttempts,
		);
	}
	return update;
}

/** Поля профілю, які показують прогрес навчання. */
const isStat = (key: string) =>
	key.startsWith("level_") ||
	[
		"totalCorrect",
		"totalAttempts",
		"bestStreak",
		"bestCorrectStreak",
		"accuracy",
		"activeDaysCount",
	].includes(key);

/**
 * Поля, яких у публічному профілі бути не повинно, бо людина вимкнула «Ділитися
 * статистикою»: і ті, що лежать там зараз, і ті, що збиралися записати.
 *
 * Прибираємо саме з документа, а не ховаємо в інтерфейсі: профіль читає кожен,
 * хто увійшов, і дані лишалися б доступними запитом повз застосунок.
 */
export function hiddenStats(
	profile: { privacy?: { shareStats?: boolean } } | undefined,
	update: Record<string, unknown> = {},
): string[] {
	if (profile?.privacy?.shareStats !== false) return [];
	return [...new Set([...Object.keys(profile), ...Object.keys(update)])].filter(
		isStat,
	);
}
