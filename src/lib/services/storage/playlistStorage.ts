import { readStoredPlaylists } from "../../data/playlistRepair";
import type { PlaylistState } from "../../data/schemas";
import { parseSyncBase, type SyncBase } from "../firebase/playlistMerge";
import { logService } from "../logService.svelte";
import { localStorageProvider } from "./storageProvider";

export const PLAYLISTS_KEY = "playlists_v2"; // Increment version for new structure
/** Останній запис, який не вдалося прочитати дослівно, — рівно таким, як був. */
export const PLAYLISTS_BACKUP_KEY = "playlists_v2_backup";

interface LoadedPlaylists {
	state: PlaylistState;
	syncBase: SyncBase | null;
}

function parseRecord(raw: string): object | null {
	try {
		const record: unknown = JSON.parse(raw);
		return record && typeof record === "object" && !Array.isArray(record)
			? record
			: null;
	} catch {
		return null;
	}
}

/** Наступне збереження перепише запис, тож сирий відкладаємо ДО відновлення. */
function backUp(raw: string) {
	if (!localStorageProvider.setItem(PLAYLISTS_BACKUP_KEY, raw)) {
		logService.error("debug", "Failed to back up damaged playlists");
	}
}

/** Збережені плейлисти; `null` — запису немає або в ньому нема чого читати. */
export function loadStoredPlaylists(): LoadedPlaylists | null {
	const raw = localStorageProvider.getItem(PLAYLISTS_KEY);
	if (raw === null) return null;

	const record = parseRecord(raw);
	if (!record) {
		logService.error("debug", "Stored playlists are unreadable, backed up");
		backUp(raw);
		return null;
	}

	const { state, repaired, incomplete } = readStoredPlaylists(record);
	if (repaired) {
		logService.warn("debug", "Stored playlists were repaired", { incomplete });
		backUp(raw);
	}
	/*
	 * База говорить «це тут було». Поруч зі станом, у якому щось пропущено, вона
	 * перетворила б пропуск на видалення, і наступна відправка стерла б хмару.
	 */
	return { state, syncBase: incomplete ? null : parseSyncBase(record) };
}
