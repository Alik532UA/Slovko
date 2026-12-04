import { PlaylistStateSchema, type PlaylistState } from "../data/schemas";
import { logService } from "../services/logService.svelte";
import { localStorageProvider } from "../services/storage/storageProvider";
import { STORAGE_ENV, STORAGE_PREFIX } from "../services/storagePrefix";
const MIGRATION_KEY = STORAGE_PREFIX + "__migrated_v1";

// Міграція wordApp_ → поточне середовище.
const WORD_APP_MIGRATION: Record<string, string> = {
	wordApp_interfaceLanguage: STORAGE_PREFIX + "interfaceLanguage",
	wordApp_settings: STORAGE_PREFIX + "settings",
	wordApp_progress: STORAGE_PREFIX + "progress",
	wordApp_daily_activity: STORAGE_PREFIX + "daily_activity",
	wordApp_playlists_v2: STORAGE_PREFIX + "playlists_v2",
	wordApp_playlists: STORAGE_PREFIX + "playlists",
};

// Міграція ключів без префіксу → поточне середовище.
const UNPREFIXED_MIGRATION: Record<string, string> = {
	app_cache_version: STORAGE_PREFIX + "app_cache_version",
	app_update_refused_version: STORAGE_PREFIX + "app_update_refused_version",
	app_update_refused_at: STORAGE_PREFIX + "app_update_refused_at",
};

/**
 * Мігрує дані зі старих ключів на ключі поточного середовища, не видаляючи джерела.
 */
export function migrateStorageKeys() {
	if (typeof window === "undefined" || STORAGE_ENV !== "prod") return;

	try {
		if (localStorage.getItem(MIGRATION_KEY)) return;
		const allMigrations = { ...WORD_APP_MIGRATION, ...UNPREFIXED_MIGRATION };
		let migratedCount = 0;

		for (const [oldKey, newKey] of Object.entries(allMigrations)) {
			const oldValue = localStorage.getItem(oldKey);
			if (oldValue !== null && localStorage.getItem(newKey) === null) {
				localStorage.setItem(newKey, oldValue);
				migratedCount++;
			}
		}

		localStorage.setItem(MIGRATION_KEY, "true");
		if (migratedCount > 0) {
			logService.log(
				"debug",
				`[Storage Migration] Copied ${migratedCount} keys to '${STORAGE_PREFIX}' namespace.`,
			);
		}
	} catch (error) {
		// Leave the marker unset so a later startup can retry.
		logService.error(
			"debug",
			"[Storage Migration] Failed to copy legacy keys",
			error,
		);
	}
}

/**
 * Read the pre-prefix playlist key. The caller validates and writes the
 * converted value through the current environment's storage provider.
 */
export function readLegacyPlaylists(): Record<string, unknown> | null {
	if (typeof window === "undefined") return null;

	try {
		const raw = localStorage.getItem("playlists");
		if (raw === null) return null;

		const parsed: unknown = JSON.parse(raw);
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
