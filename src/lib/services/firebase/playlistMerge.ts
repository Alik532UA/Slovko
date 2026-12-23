import {
	PlaylistStateSchema,
	type Playlist,
	type PlaylistState,
} from "../../data/schemas";
import type { MergeErrorReporter } from "./syncMerge";

/*
 * ПЛЕЙЛІСТИ ЗЛИВАЮТЬСЯ З ТРЬОХ СТОРІН, а не «чий updatedAt новіший, той і правий».
 *
 * Перемога цілого стану означала: гість помилився в одному слові, його стан став
 * новішим, і вхід в акаунт стирав у хмарі всі плейлисти, яких на цьому пристрої
 * немає. Поелементне об'єднання без третьої сторони теж не годиться: воно не
 * відрізняє «ще не бачив» від «видалив» і повертало б видалене.
 *
 * Третя сторона — база: стан, на якому цей пристрій і хмара востаннє збіглися.
 * Є в базі, але зникло на одному боці — видалено там. Немає в базі — додано.
 * База невідома (перший вхід, чужий акаунт) — нічого не видаляємо.
 */

const wordId = (word: Playlist["words"][number]) =>
	typeof word === "string" ? word : word.id;

/** Firestore віддає поля за абеткою, місцевий стан — у порядку схеми. */
const canonical = (value: unknown): string =>
	JSON.stringify(value, (_key, inner: unknown) =>
		inner && typeof inner === "object" && !Array.isArray(inner)
			? Object.fromEntries(
					Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)),
				)
			: inner,
	);

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Злиття набору за ключем: порядок місцевий, далі те, чого тут ще не було. */
function mergeSet<T>(
	base: T[] | null,
	local: T[],
	cloud: T[],
	key: (item: T) => string,
	both: (base: T | undefined, local: T, cloud: T) => T,
): T[] {
	const inBase = new Map((base ?? []).map((item) => [key(item), item]));
	const inLocal = new Map(local.map((item) => [key(item), item]));
	const inCloud = new Map(cloud.map((item) => [key(item), item]));
	// Зник на одному боці: видалення поважаємо, якщо другий бік його не змінював.
	const survives = (item: T) => {
		const before = inBase.get(key(item));
		return before === undefined || !same(before, item);
	};
	const merged: T[] = [];
	for (const [id, item] of inLocal) {
		const theirs = inCloud.get(id);
		if (theirs !== undefined) merged.push(both(inBase.get(id), item, theirs));
		else if (survives(item)) merged.push(item);
	}
	for (const [id, item] of inCloud) {
		if (!inLocal.has(id) && survives(item)) merged.push(item);
	}
	return merged;
}

function mergePlaylistObjects(
	base: Playlist | undefined,
	local: Playlist,
	cloud: Playlist,
	localIsNewer: boolean,
): Playlist {
	const pick = <K extends keyof Playlist>(key: K): Playlist[K] => {
		if (!base) return localIsNewer ? local[key] : cloud[key];
		return same(local[key], base[key]) ? cloud[key] : local[key];
	};
	return {
		...cloud,
		...local,
		name: pick("name"),
		description: pick("description"),
		color: pick("color"),
		icon: pick("icon"),
		words: mergeSet(
			base ? base.words : null,
			local.words,
			cloud.words,
			wordId,
			(before, mine, theirs) => (same(mine, before) ? theirs : mine),
		),
	};
}

/**
 * Злити плейлисти пристрою з хмарними.
 *
 * `null` — хмарний стан не розібрався. Це не «там порожньо»: писати поверх у
 * такому разі не можна, тож викликач пропускає плейлисти цілком.
 */
export function mergePlaylists(
	local: PlaylistState,
	cloud: PlaylistState | null,
	base: PlaylistState | null,
	onParseError?: MergeErrorReporter,
): PlaylistState | null {
	if (!cloud) return local;
	let theirs: PlaylistState;
	try {
		theirs = PlaylistStateSchema.parse(cloud);
	} catch (e) {
		onParseError?.("Failed to parse playlists", e);
		return null;
	}

	const localIsNewer = (local.updatedAt || 0) >= (theirs.updatedAt || 0);
	const system = (id: keyof PlaylistState["systemPlaylists"]) =>
		mergePlaylistObjects(
			base?.systemPlaylists[id],
			local.systemPlaylists[id],
			theirs.systemPlaylists[id],
			localIsNewer,
		);
	const systemPlaylists = {
		favorites: system("favorites"),
		mistakes: system("mistakes"),
		extra: system("extra"),
	};

	// Лічильник має сенс лише для слова, яке ще лежить у «Помилках».
	const mistakes = new Set(systemPlaylists.mistakes.words.map(wordId));
	const mistakeMetadata: Record<string, number> = {};
	for (const id of mistakes) {
		const mine = local.mistakeMetadata[id];
		const cloudValue = theirs.mistakeMetadata[id];
		const before = base?.mistakeMetadata[id];
		const value =
			mine === undefined || (base && mine === before)
				? (cloudValue ?? mine)
				: mine;
		if (value !== undefined) mistakeMetadata[id] = value;
	}

	return {
		...theirs,
		...local,
		customPlaylists: mergeSet(
			base ? base.customPlaylists : null,
			local.customPlaylists,
			theirs.customPlaylists,
			(playlist) => playlist.id,
			(before, mine, cloudPlaylist) =>
				mergePlaylistObjects(before, mine, cloudPlaylist, localIsNewer),
		),
		systemPlaylists,
		mistakeMetadata,
		updatedAt: Math.max(local.updatedAt || 0, theirs.updatedAt || 0),
	};
}

/**
 * Стан, на якому пристрій і хмара востаннє збіглися, — та сама «база».
 * Прив'язана до акаунта: чужа сказала б «видалено» про те, чого ця людина ніколи
 * не мала. Лежить у записі самих плейлистів (див. `persist` у `PlaylistStore`).
 */
export interface SyncBase {
	uid: string;
	state: PlaylistState;
}

/** База зі збереженого запису. Немає чи зіпсована — `null`, і це безпечно. */
export function parseSyncBase(record: unknown): SyncBase | null {
	const saved = (record as { syncBase?: { uid?: unknown; state?: unknown } })
		?.syncBase;
	if (typeof saved?.uid !== "string" || !saved.state) return null;
	const parsed = PlaylistStateSchema.safeParse(saved.state);
	return parsed.success ? { uid: saved.uid, state: parsed.data } : null;
}
