import {
	AppSettingsSchema,
	PlaylistStateSchema,
	type AppSettings,
	type LevelStats,
	type Playlist,
	type PlaylistState,
	type ProgressState,
	type WordProgress,
} from "../../data/schemas";

type MergeErrorReporter = (message: string, error: unknown) => void;

export function mergeArrays<T>(
	local: T[],
	cloud: T[],
	getId: (item: T) => string = (i) => (i as unknown as { id: string }).id,
): T[] {
	const map = new Map<string, T>();
	cloud.forEach((item) => map.set(getId(item), item));
	local.forEach((item) => map.set(getId(item), item));
	return Array.from(map.values());
}

function deepMergeSettings(
	base: AppSettings,
	updates: AppSettings,
): AppSettings {
	const result = { ...base, ...updates };
	if (base.voicePreferences && updates.voicePreferences) {
		result.voicePreferences = {
			...base.voicePreferences,
			...updates.voicePreferences,
		};
	}
	result.lastSeenFollowerAt = Math.max(
		base.lastSeenFollowerAt || 0,
		updates.lastSeenFollowerAt || 0,
	);
	return result;
}

export function mergeSettings(
	local: AppSettings,
	cloud: AppSettings | null,
	onParseError?: MergeErrorReporter,
): AppSettings {
	if (!cloud) return local;
	try {
		const cloudSettings = AppSettingsSchema.parse(cloud);
		return (cloudSettings.updatedAt || 0) > (local.updatedAt || 0)
			? deepMergeSettings(local, cloudSettings)
			: deepMergeSettings(cloudSettings, local);
	} catch (e) {
		onParseError?.("Failed to parse cloud settings", e);
		return local;
	}
}

function mergeWordProgress(
	local: Record<string, WordProgress>,
	cloud: Record<string, WordProgress>,
): Record<string, WordProgress> {
	const merged = { ...cloud };
	for (const [key, lVal] of Object.entries(local)) {
		const cVal = cloud[key];
		if (!cVal || lVal.correctCount > cVal.correctCount) merged[key] = lVal;
	}
	return merged;
}

function mergeLevelStats(
	local: Record<string, LevelStats>,
	cloud: Record<string, LevelStats>,
): Record<string, LevelStats> {
	const merged = { ...cloud };
	for (const key of Object.keys(merged)) {
		if (key.includes(",") || key === "ALL") delete merged[key];
	}
	for (const [lvl, l] of Object.entries(local)) {
		const c = merged[lvl];
		if (!c || l.totalCorrect >= c.totalCorrect) merged[lvl] = l;
	}
	return merged;
}

export function mergeProgress(
	local: ProgressState,
	cloud: ProgressState,
): ProgressState {
	const levelStats = mergeLevelStats(local.levelStats, cloud.levelStats || {});
	const sumLevelCorrect = Object.values(levelStats).reduce(
		(sum, s) => sum + s.totalCorrect,
		0,
	);
	const baseTotalCorrect = Math.max(
		local.totalCorrect,
		cloud.totalCorrect || 0,
	);
	const restored = Math.max(
		local.restoredPoints || 0,
		cloud.restoredPoints || 0,
	);
	const validatedTotalCorrect = Math.max(
		baseTotalCorrect,
		sumLevelCorrect + restored,
	);

	return {
		...local,
		...cloud,
		totalCorrect: validatedTotalCorrect,
		totalAttempts: Math.max(local.totalAttempts, cloud.totalAttempts || 0),
		restoredPoints: restored,
		streak: Math.max(local.streak || 0, cloud.streak || 0),
		dailyCorrect: Math.max(local.dailyCorrect || 0, cloud.dailyCorrect || 0),
		lastCorrectDate:
			(local.lastCorrectDate || "") >= (cloud.lastCorrectDate || "")
				? local.lastCorrectDate
				: cloud.lastCorrectDate,
		lastStreakUpdateDate:
			(local.lastStreakUpdateDate || "") >= (cloud.lastStreakUpdateDate || "")
				? local.lastStreakUpdateDate
				: cloud.lastStreakUpdateDate,
		restorationHistory: mergeArrays(
			local.restorationHistory || [],
			cloud.restorationHistory || [],
			(i) => (i.timestamp + i.reason).toString(),
		),
		bestStreak: Math.max(local.bestStreak, cloud.bestStreak || 0),
		bestCorrectStreak: Math.max(
			local.bestCorrectStreak,
			cloud.bestCorrectStreak || 0,
		),
		activeDaysCount: Math.max(
			local.activeDaysCount || 0,
			cloud.activeDaysCount || 0,
		),
		lastUpdated: Math.max(local.lastUpdated, cloud.lastUpdated || 0),
		words: mergeWordProgress(local.words, cloud.words || {}),
		levelStats,
	};
}

function mergePlaylistObjects(local: Playlist, cloud: Playlist): Playlist {
	return {
		...cloud,
		...local,
		words: mergeArrays(local.words || [], cloud.words || [], (w) =>
			typeof w === "string" ? w : w.id,
		),
	};
}

export function mergePlaylists(
	local: PlaylistState,
	cloud: PlaylistState | null,
	onParseError?: MergeErrorReporter,
): PlaylistState {
	if (!cloud) return local;
	try {
		const validCloud = PlaylistStateSchema.parse(cloud);
		if ((validCloud.updatedAt || 0) > (local.updatedAt || 0)) return validCloud;
		if ((local.updatedAt || 0) > (validCloud.updatedAt || 0)) return local;
		return {
			...local,
			customPlaylists: mergeArrays(
				local.customPlaylists,
				validCloud.customPlaylists,
			),
			systemPlaylists: {
				favorites: mergePlaylistObjects(
					local.systemPlaylists.favorites,
					validCloud.systemPlaylists.favorites,
				),
				extra: mergePlaylistObjects(
					local.systemPlaylists.extra,
					validCloud.systemPlaylists.extra,
				),
				mistakes: mergePlaylistObjects(
					local.systemPlaylists.mistakes,
					validCloud.systemPlaylists.mistakes,
				),
			},
			mistakeMetadata: {
				...validCloud.mistakeMetadata,
				...local.mistakeMetadata,
			},
		};
	} catch (e) {
		onParseError?.("Failed to parse playlists", e);
		return local;
	}
}
