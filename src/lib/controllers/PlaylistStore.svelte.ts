/**
 * Playlist Store — Stores user collections (Favorites, Mistakes, Extra + Custom)
 * Persisted to localStorage
 */
import { browser } from "$app/env";
import { SyncService } from "../services/firebase/SyncService.svelte";
import { settingsStore } from "./SettingsStore.svelte";
import { logService } from "../services/logService.svelte";
import {
	localStorageProvider,
	readStorageEvent,
} from "../services/storage/storageProvider";
import { STORAGE_ENV } from "../services/storagePrefix";
import { migrateLegacyPlaylists } from "../utils/storageMigration";
import {
	parseSyncBase,
	type SyncBase,
} from "../services/firebase/playlistMerge";
import type { WordPair, PlaylistId, CustomWord, WordKey } from "../types";
import {
	PlaylistStateSchema,
	type PlaylistState,
	type Playlist,
} from "../data/schemas";
import {
	PLAYLIST_LIMITS,
	clipPlaylist,
	clipText,
} from "../data/playlistLimits";
import { readStoredPlaylists } from "../data/playlistRepair";
import {
	PLAYLISTS_BACKUP_KEY,
	PLAYLISTS_KEY as STORAGE_KEY,
	loadStoredPlaylists,
} from "../services/storage/playlistStorage";

const IMPORT_SUFFIX = " (Import)";
const MISTAKE_REMOVAL_THRESHOLD = 3;

export interface MistakeEntry {
	pair: WordPair;
	correctStreak: number;
}

// Local defaults matching schema for initialization
const DEFAULT_SYSTEM_PLAYLISTS = {
	favorites: {
		id: "favorites",
		name: "playlists.favorites",
		isSystem: true,
		words: [],
		createdAt: Date.now(),
		color: "#2ecc71",
		description: "",
		icon: "Bookmark",
	},
	mistakes: {
		id: "mistakes",
		name: "playlists.mistakes",
		isSystem: true,
		words: [],
		createdAt: Date.now(),
		color: "#e74c3c",
		description: "",
		icon: "Bookmark",
	},
	extra: {
		id: "extra",
		name: "playlists.extra",
		isSystem: true,
		words: [],
		createdAt: Date.now(),
		color: "#3a8fd6",
		description: "",
		icon: "Bookmark",
	},
};

const DEFAULT_STATE: PlaylistState = {
	customPlaylists: [],
	systemPlaylists: { ...DEFAULT_SYSTEM_PLAYLISTS },
	mistakeMetadata: {},
	updatedAt: 0,
	dbVersion: 1,
};

function createPlaylistStore() {
	let syncBase: SyncBase | null = null;
	let state = $state<PlaylistState>(loadState());

	/*
	 * База злиття лежить в ОДНОМУ записі зі станом, і це умова правильності.
	 * Окремий ключ інша вкладка читала б уже новим, маючи в пам'яті ще старий
	 * стан, — і різниця між ними виглядала б як видалення.
	 */
	function persist() {
		localStorageProvider.setJson(STORAGE_KEY, { ...state, syncBase });
	}

	function loadState(): PlaylistState {
		if (!browser) return DEFAULT_STATE;
		try {
			// Try new structure first
			const stored = loadStoredPlaylists();
			if (stored) {
				syncBase = stored.syncBase;
				return stored.state;
			}

			const migrated =
				STORAGE_ENV === "prod"
					? migrateLegacyPlaylists(STORAGE_KEY, DEFAULT_STATE)
					: null;
			if (migrated) {
				return migrated;
			}
		} catch (e) {
			logService.error("debug", "Failed to load playlists", e);
		}
		return DEFAULT_STATE;
	}

	function saveState() {
		if (browser) {
			state = { ...state, updatedAt: Date.now() };
			persist();
			SyncService.uploadAll();
		}
	}

	if (browser) {
		window.addEventListener("storage", (e: StorageEvent) => {
			const record = readStorageEvent(e, STORAGE_KEY);
			if (!record) return;
			const stored = readStoredPlaylists(record);
			// Неповний запис гірший за той, що в пам'яті: пропуск став би видаленням.
			if (stored.incomplete) return;
			state = stored.state;
			syncBase = parseSyncBase(record);
		});
	}

	return {
		get customPlaylists() {
			return state.customPlaylists;
		},
		get systemPlaylists() {
			return state.systemPlaylists;
		},
		get mistakeMetadata() {
			return state.mistakeMetadata;
		},
		get allPlaylists() {
			return [
				state.systemPlaylists.favorites,
				state.systemPlaylists.mistakes,
				state.systemPlaylists.extra,
				...state.customPlaylists,
			];
		},

		/** Стан, спільний із хмарою цього акаунта; `null` — ще не синхронізувалися. */
		syncBaseFor(uid: string): PlaylistState | null {
			return syncBase?.uid === uid ? syncBase.state : null;
		},

		/** Internal set for SyncService */
		_internalSet(newData: unknown, base?: { uid: string; state: unknown }) {
			if (!newData) return;

			try {
				// Validate and normalize incoming cloud data using Zod
				const validData = PlaylistStateSchema.parse(newData);
				state = validData;
				if (base) {
					syncBase = {
						uid: base.uid,
						state: PlaylistStateSchema.parse(base.state),
					};
				}

				if (browser) persist();
			} catch (e: unknown) {
				logService.error("debug", "Failed to sync playlists: invalid data", e);
			}
		},

		// CRUD for Custom Playlists
		createPlaylist(
			name: string,
			description: string = "",
			color: string = "#FF5733",
			icon: string = "Bookmark",
		) {
			const newPlaylist: Playlist = clipPlaylist({
				id: crypto.randomUUID(),
				name,
				description,
				color,
				icon,
				isSystem: false,
				words: [],
				createdAt: Date.now(),
			});
			state.customPlaylists = [...state.customPlaylists, newPlaylist];
			saveState();
			return newPlaylist;
		},

		updatePlaylist(id: PlaylistId, changes: Partial<Playlist>) {
			const data = clipPlaylist(changes);
			if (id === "favorites" || id === "mistakes" || id === "extra") {
				// Only allow updating words/metadata for system playlists
				const key = id as keyof typeof state.systemPlaylists;
				state = {
					...state,
					systemPlaylists: {
						...state.systemPlaylists,
						[key]: {
							...state.systemPlaylists[key],
							...data,
							isSystem: true,
							id,
						},
					},
				};
			} else {
				state = {
					...state,
					customPlaylists: state.customPlaylists.map((p: Playlist) =>
						p.id === id ? { ...p, ...data, isSystem: false, id } : p,
					),
				};
			}
			saveState();
		},

		deletePlaylist(id: PlaylistId) {
			if (id === "favorites" || id === "mistakes" || id === "extra") return;

			// Якщо видаляється активний плейліст - прибираємо його з вибору
			if (settingsStore.value.currentPlaylists.includes(id)) {
				const remaining = settingsStore.value.currentPlaylists.filter(
					(p) => p !== id,
				);
				if (remaining.length === 0) {
					settingsStore.setLevel("A1");
				} else {
					settingsStore.setPlaylist(remaining);
				}
			}

			state = {
				...state,
				customPlaylists: state.customPlaylists.filter(
					(p: Playlist) => p.id !== id,
				),
			};
			saveState();
		},

		addWordToPlaylist(playlistId: PlaylistId, word: WordKey | CustomWord) {
			const playlist = this.getPlaylist(playlistId);
			if (!playlist) return;

			const wordId = typeof word === "string" ? word : word.id;
			if (
				playlist.words.some(
					(w) => (typeof w === "string" ? w : w.id) === wordId,
				)
			)
				return;

			const updatedWords = [...playlist.words, word];
			this.updatePlaylist(playlistId, { words: updatedWords });
		},

		removeWordFromPlaylist(playlistId: PlaylistId, wordId: string) {
			const playlist = this.getPlaylist(playlistId);
			if (!playlist) return;

			logService.log(
				"store",
				`Removing word "${wordId}" from playlist "${playlistId}"`,
			);

			const updatedWords = playlist.words.filter(
				(w) => (typeof w === "string" ? w : w.id) !== wordId,
			);
			this.updatePlaylist(playlistId, { words: updatedWords });
		},

		getPlaylist(id: PlaylistId): Playlist | undefined {
			if (id === "favorites") return state.systemPlaylists.favorites;
			if (id === "mistakes") return state.systemPlaylists.mistakes;
			if (id === "extra") return state.systemPlaylists.extra;
			return state.customPlaylists.find((p: Playlist) => p.id === id);
		},

		/**
		 * Експортувати плейліст у JSON
		 */
		exportToJSON(id: PlaylistId): string {
			const playlist = this.getPlaylist(id);
			if (!playlist) return "";
			return JSON.stringify(
				{
					id: playlist.id,
					app: "Slovko",
					name: playlist.name,
					description: playlist.description,
					color: playlist.color,
					icon: playlist.icon,
					isSystem: playlist.isSystem,
					words: playlist.words,
					createdAt: playlist.createdAt,
				},
				null,
				2,
			);
		},

		/**
		 * Експортувати плейліст у текстовий формат
		 */
		exportToText(id: PlaylistId): string {
			const playlist = this.getPlaylist(id);
			if (!playlist) return "";

			let text = `App: Slovko\n`;
			text += `Name: ${playlist.name}\n`;
			if (playlist.description)
				text += `Description: ${playlist.description}\n`;
			text += `Color: ${playlist.color}\n`;
			text += `Icon: ${playlist.icon}\n`;
			text += "---\n";

			playlist.words.forEach((w) => {
				if (typeof w === "string") {
					text += `${w}\n`;
				} else {
					text += `${w.left}|${w.right}\n`;
				}
			});

			return text;
		},

		/**
		 * Імпортувати плейліст з об'єкта або рядка
		 */
		importFromData(input: unknown): Playlist | null {
			try {
				interface ImportedData {
					app?: string;
					name?: string;
					description?: string;
					color?: string;
					icon?: string;
					words?: (string | CustomWord)[];
					_legacy?: boolean;
				}

				let data: ImportedData;
				if (typeof input === "string") {
					const trimmed = input.trim();
					if (trimmed.startsWith("{")) {
						data = JSON.parse(trimmed) as ImportedData;
						// Сувора перевірка JSON
						if (data.app !== "Slovko") return null;
					} else {
						// Parse custom text format
						const lines = trimmed.split("\n");

						// Сувора перевірка першого рядка TXT
						if (!lines[0].startsWith("App: Slovko")) return null;

						let name = "Imported Playlist";
						let desc = "";
						let color = "#3a8fd6";
						let icon = "Bookmark";
						let words: (string | CustomWord)[] = [];

						// Якщо немає роздільника, вважаємо що все це слова
						let parsingWords = !trimmed.includes("---");

						for (let i = 1; i < lines.length; i++) {
							let line = lines[i].trim();
							if (!line) continue;
							if (line === "---") {
								parsingWords = true;
								continue;
							}
							if (!parsingWords) {
								if (line.startsWith("Name:"))
									name = line.replace("Name:", "").trim();
								else if (line.startsWith("Description:"))
									desc = line.replace("Description:", "").trim();
								else if (line.startsWith("Color:"))
									color = line.replace("Color:", "").trim();
								else if (line.startsWith("Icon:"))
									icon = line.replace("Icon:", "").trim();
							} else {
								if (line.includes("|")) {
									const [left, right] = line.split("|");
									words.push({
										id: `custom-${Date.now()}-${Math.random()}`,
										left,
										right,
									});
								} else {
									words.push(line);
								}
							}
						}
						data = { name, description: desc, color, icon, words };
					}
				} else {
					data = input as ImportedData;
					// Перевірка об'єкта, якщо він прийшов не як рядок
					if (data.app !== "Slovko" && !data._legacy) return null;
				}

				if (!data.name || !Array.isArray(data.words)) {
					throw new Error("Invalid playlist data");
				}

				// Файл пише хто завгодно: беремо з нього лише те, що прочитається й потім
				const [imported] = readStoredPlaylists({
					customPlaylists: [{ ...data, id: "import" }],
				}).state.customPlaylists;
				if (!imported) throw new Error("Invalid playlist data");

				// Перевірка на конфлікт імен
				let finalName = imported.name;
				const exists = this.allPlaylists.some((p) => p.name === finalName);
				if (exists) {
					const room = PLAYLIST_LIMITS.name - IMPORT_SUFFIX.length;
					finalName = clipText(finalName, room) + IMPORT_SUFFIX;
				}

				const newPlaylist = this.createPlaylist(
					finalName,
					imported.description,
					imported.color,
					imported.icon,
				);

				if (newPlaylist) {
					this.updatePlaylist(newPlaylist.id, { words: imported.words });
					return this.getPlaylist(newPlaylist.id) || null;
				}
			} catch (e) {
				logService.error("debug", "Failed to import playlist", e);
			}
			return null;
		},

		// System specific helpers (Legacy compatibility)
		toggleFavorite(wordKey: WordKey) {
			const isFav = state.systemPlaylists.favorites.words.includes(wordKey);
			if (isFav) {
				this.removeWordFromPlaylist("favorites", wordKey);
			} else {
				this.addWordToPlaylist("favorites", wordKey);
			}
		},

		isFavorite(wordKey: WordKey) {
			return state.systemPlaylists.favorites.words.includes(wordKey);
		},

		toggleExtra(wordKey: WordKey) {
			const isExtra = state.systemPlaylists.extra.words.includes(wordKey);
			if (isExtra) {
				this.removeWordFromPlaylist("extra", wordKey);
			} else {
				this.addWordToPlaylist("extra", wordKey);
			}
		},

		isExtra(wordKey: WordKey) {
			return state.systemPlaylists.extra.words.includes(wordKey);
		},

		// Mistakes logic
		recordMistake(wordKey: WordKey) {
			if (!state.systemPlaylists.mistakes.words.includes(wordKey)) {
				this.addWordToPlaylist("mistakes", wordKey);
			}
			state = {
				...state,
				mistakeMetadata: {
					...state.mistakeMetadata,
					[wordKey]: 0,
				},
			};
			saveState();
		},

		recordCorrect(wordKey: WordKey) {
			if (state.systemPlaylists.mistakes.words.includes(wordKey)) {
				const currentStreak = (state.mistakeMetadata[wordKey] || 0) + 1;
				if (currentStreak >= MISTAKE_REMOVAL_THRESHOLD) {
					this.removeWordFromPlaylist("mistakes", wordKey);
					const newMetadata = { ...state.mistakeMetadata };
					delete newMetadata[wordKey];
					state = { ...state, mistakeMetadata: newMetadata };
				} else {
					state = {
						...state,
						mistakeMetadata: {
							...state.mistakeMetadata,
							[wordKey]: currentStreak,
						},
					};
				}
				saveState();
				return true;
			}
			return false;
		},

		/** Скинути плейлісти (тільки локально) */
		reset() {
			state = {
				...DEFAULT_STATE,
				systemPlaylists: { ...DEFAULT_SYSTEM_PLAYLISTS },
			};
			// Порожній стан поруч зі старою базою читався б як «людина видалила все»,
			// і наступна відправка стерла б хмару.
			syncBase = null;
			if (browser) {
				// Копія зіпсованого запису — теж дані того, хто виходить.
				localStorageProvider.removeItem(PLAYLISTS_BACKUP_KEY);
				// An empty prefixed state prevents legacy reimport without deleting
				// the unowned shared-origin key.
				persist();
			}
		},

		/** Отримати snapshot для завантаження в гру */
		getSnapshot() {
			const system = state.systemPlaylists;
			return {
				favorites: system.favorites.words.map((w: string | CustomWord) => {
					const id = typeof w === "string" ? w : w.id;
					return { id, source: id, target: id };
				}),
				extra: system.extra.words.map((w: string | CustomWord) => {
					const id = typeof w === "string" ? w : w.id;
					return { id, source: id, target: id };
				}),
				mistakes: system.mistakes.words.map((w: string | CustomWord) => {
					const id = typeof w === "string" ? w : w.id;
					return {
						pair: { id, source: id, target: id },
						correctStreak: state.mistakeMetadata[id] || 0,
					};
				}),
				custom: state.customPlaylists.map((p: Playlist) => ({
					id: p.id,
					name: p.name,
					words: p.words.map((w) => {
						if (typeof w === "string") return w;
						return {
							id: w.id,
							left: w.left,
							right: w.right,
							transcription: w.transcription,
						};
					}),
				})),
			};
		},

		/** Отримати повний об'єкт стану для синхронізації */
		getSnapshotState(): PlaylistState {
			return { ...state };
		},
	};
}

export const playlistStore = createPlaylistStore();
