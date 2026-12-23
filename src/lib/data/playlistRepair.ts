import { z } from "zod";

import { clipPlaylist } from "./playlistLimits";
import {
	PlaylistSchema,
	PlaylistStateCoreSchema,
	PlaylistStateSchema,
	PlaylistWordSchema,
	normalizePlaylistState,
	type Playlist,
	type PlaylistState,
} from "./schemas";

/** Плейліст із того, що в ньому ще можна прочитати; `null` — нема з чого. */
export function salvagePlaylist(value: unknown): Playlist | null {
	if (!value || typeof value !== "object") return null;
	const source = clipPlaylist(value as Partial<Playlist>);
	const words = (Array.isArray(source.words) ? source.words : []).filter(
		(word) => PlaylistWordSchema.safeParse(word).success,
	);
	const whole = PlaylistSchema.safeParse({ ...source, words });
	if (whole.success) return whole.data;
	// Зіпсоване оформлення не привід втрачати слова: беремо типове.
	const { id, name, isSystem } = source;
	const bare = PlaylistSchema.safeParse({ id, name, isSystem, words });
	return bare.success ? bare.data : null;
}

export interface StoredPlaylists {
	state: PlaylistState;
	/** Запис прочитано не дослівно: щось укорочено або пропущено. */
	repaired: boolean;
	/**
	 * Щось пропущено. Такий стан не можна порівнювати з базою злиття: пропуск
	 * виглядав би як видалення, і воно поїхало б у хмару.
	 */
	incomplete: boolean;
}

/**
 * Чи всі списки на місці. Нормалізація мовчки ставить порожній список замість
 * зіпсованого, і схема такий стан приймає — тож питати треба сам запис.
 */
function hasEveryList(record: unknown): boolean {
	const { customPlaylists, systemPlaylists } = (record ?? {}) as Record<
		string,
		unknown
	>;
	const system = (systemPlaylists ?? {}) as Record<string, unknown>;
	return (
		Array.isArray(customPlaylists) &&
		[...customPlaylists, system.favorites, system.mistakes, system.extra].every(
			(playlist) =>
				Array.isArray(
					(playlist as Partial<Playlist> | null | undefined)?.words,
				),
		)
	);
}

/** Прочитати місцевий запис так, щоб один зіпсований плейліст не забрав решту. */
export function readStoredPlaylists(record: unknown): StoredPlaylists {
	const normalized = normalizePlaylistState(record) ?? {};
	const incomplete = !hasEveryList(record);
	const exact = PlaylistStateCoreSchema.safeParse(normalized);
	if (exact.success)
		return { state: exact.data, repaired: incomplete, incomplete };
	const clipped = PlaylistStateSchema.safeParse(record);
	if (clipped.success)
		return { state: clipped.data, repaired: true, incomplete };

	const source = normalized as Partial<PlaylistState>;
	const system = source.systemPlaylists;
	const defaults = PlaylistStateCoreSchema.parse({}).systemPlaylists;
	const updatedAt = z.number().safeParse(source.updatedAt);
	return {
		state: PlaylistStateCoreSchema.parse({
			customPlaylists: (source.customPlaylists ?? []).flatMap(
				(playlist) => salvagePlaylist(playlist) ?? [],
			),
			systemPlaylists: {
				favorites: salvagePlaylist(system?.favorites) ?? defaults.favorites,
				mistakes: salvagePlaylist(system?.mistakes) ?? defaults.mistakes,
				extra: salvagePlaylist(system?.extra) ?? defaults.extra,
			},
			mistakeMetadata: Object.fromEntries(
				Object.entries(source.mistakeMetadata ?? {}).filter(
					([, streak]) => z.number().safeParse(streak).success,
				),
			),
			updatedAt: updatedAt.success ? updatedAt.data : 0,
		}),
		repaired: true,
		incomplete: true,
	};
}
