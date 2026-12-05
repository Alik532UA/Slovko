import { PlaylistStateSchema, type PlaylistState } from "../data/schemas";
import { logService } from "../services/logService.svelte";
import {
	copyLegacyLocalStorageKeys,
	localStorageProvider,
	readLegacyLocalStorageItem,
} from "../services/storage/storageProvider";
import { STORAGE_ENV } from "../services/storagePrefix";
const MIGRATION_KEY = "__migrated_v1";

// Міграція wordApp_ → поточне середовище.
const WORD_APP_MIGRATION: Record<string, string> = {
	wordApp_interfaceLanguage: "interfaceLanguage",
	wordApp_settings: "settings",
	wordApp_progress: "progress",
	wordApp_daily_activity: "daily_activity",
	wordApp_playlists_v2: "playlists_v2",
	wordApp_playlists: "playlists",
};

// Міграція ключів без префіксу → поточне середовище.
const UNPREFIXED_MIGRATION: Record<string, string> = {
	app_cache_version: "app_cache_version",
	app_update_refused_version: "app_update_refused_version",
	app_update_refused_at: "app_update_refused_at",
};

/**
 * Мігрує дані зі старих ключів на ключі поточного середовища, не видаляючи джерела.
 */
export function migrateStorageKeys() {
	if (typeof window === "undefined" || STORAGE_ENV !== "prod") return;

	const result = copyLegacyLocalStorageKeys(MIGRATION_KEY, {
		...WORD_APP_MIGRATION,
		...UNPREFIXED_MIGRATION,
	});
	if (result.status === "failed") {
		logService.error(
			"debug",
			"[Storage Migration] Failed to copy legacy keys",
			result.error,
		);
	} else if (result.status === "copied" && result.count > 0) {
		logService.log(
			"debug",
			`[Storage Migration] Copied ${result.count} keys to the current namespace.`,
		);
	}
}

/**
 * Read the pre-prefix playlist key. The caller validates and writes the
 * converted value through the current environment's storage provider.
 */
export function readLegacyPlaylists(): Record<string, unknown> | null {
	if (typeof window === "undefined") return null;

	const read = readLegacyLocalStorageItem("playlists");
	if (!read.ok) {
		logService.error(
			"debug",
			"[Storage Migration] Failed to read legacy playlists",
			read.error,
		);
		return null;
	}
	if (read.value === null) return null;

	try {
		const parsed: unknown = JSON.parse(read.value);
		if (
			parsed === null ||
			typeof parsed !== "object" ||
			Array.isArray(parsed)
		) {
			logService.error(
				"debug",
				"[Storage Migration] Legacy playlists value is not an object",
			);
			return null;
		}

		return parsed as Record<string, unknown>;
	} catch (error) {
		logService.error(
			"debug",
			"[Storage Migration] Failed to read legacy playlists",
			error,
		);
		return null;
	}
}

export function migrateLegacyPlaylists(
	storageKey: string,
	fallbackState: PlaylistState,
): PlaylistState | null {
	const oldData = readLegacyPlaylists();
	if (!oldData) return null;

	try {
		const migrated = structuredClone(fallbackState);
		if (Array.isArray(oldData.favorites)) {
			migrated.systemPlaylists.favorites.words = oldData.favorites.map(
				(p: { id: string }) => p.id,
			);
		}
		if (Array.isArray(oldData.extra)) {
			migrated.systemPlaylists.extra.words = oldData.extra.map(
				(p: { id: string }) => p.id,
			);
		}
		if (Array.isArray(oldData.mistakes)) {
			migrated.systemPlaylists.mistakes.words = oldData.mistakes.map(
				(m: { pair: { id: string } }) => m.pair.id,
			);
			oldData.mistakes.forEach(
				(m: { pair: { id: string }; correctStreak: number }) => {
					migrated.mistakeMetadata[m.pair.id] = m.correctStreak;
				},
			);
		}

		const validated = PlaylistStateSchema.parse(migrated);
		if (!localStorageProvider.setJson(storageKey, validated)) {
			logService.error("debug", "Failed to persist migrated legacy playlists");
		}
		return validated;
	} catch (error) {
		logService.error(
			"debug",
			"[Storage Migration] Failed to migrate legacy playlists",
			error,
		);
		return null;
	}
}
