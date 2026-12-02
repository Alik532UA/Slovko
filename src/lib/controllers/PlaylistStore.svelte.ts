/**
 * Playlist Store — Stores user collections (Favorites, Mistakes, Extra + Custom)
 * Persisted to localStorage
 */
import { browser } from "$app/env";
import { SyncService } from "../services/firebase/SyncService.svelte";
import { settingsStore } from "./SettingsStore.svelte";
import { logService } from "../services/logService.svelte";
import { localStorageProvider } from "../services/storage/storageProvider";
import type { WordPair, PlaylistId, CustomWord, WordKey } from "../types";
import {
	PlaylistStateSchema,
	type PlaylistState,
	type Playlist,
} from "../data/schemas";

const STORAGE_KEY = "playlists_v2"; // Increment version for new structure
const LEGACY_STORAGE_KEY = "playlists";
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
	let state = $state<PlaylistState>(loadState());

	function loadState(): PlaylistState {
		if (!browser) return DEFAULT_STATE;
		try {
			// Try new structure first
			const validated = localStorageProvider.getJson(STORAGE_KEY);
			if (validated) {
				// Use Zod to validate and fill defaults/missing fields
				return PlaylistStateSchema.parse(validated);
			}

			// Fallback to legacy and migrate.
			//
			// Голий `localStorage`, а не фасад, і це не недогляд: `LEGACY_STORAGE_KEY`
			// дорівнює `"playlists"` БЕЗ префікса — ключ третього покоління, старший
			// за саму конвенцію `slovko_`. Фасад читає `slovko_playlists`, тобто інший
			// ключ, і легасі-дані лишилися б недосяжними. STORAGE-NAMESPACE-v8 Крок 4
			// дозволяє читати неперфіксовані ключі саме в міграції.
			//
			// БОРГ: правильний дім для цього — `utils/storageMigration.ts`, де вже
			// живе мапа старих ключів. Не перенесено, бо там міграція одноразова
			// (guard на `__migrated_v1`), і додавання запису змінило б поведінку для
			// тих, хто вже мігрував.
			// eslint-disable-next-line no-restricted-globals
			const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
			if (legacy) {
				const oldData = JSON.parse(legacy);
				// Migrate and then validate to ensure structure
				return PlaylistStateSchema.parse(migrateFromLegacy(oldData));
			}
		} catch (e) {
			logService.error("debug", "Failed to load playlists", e);
		}
		return DEFAULT_STATE;
	}

	function migrateFromLegacy(oldData: Record<string, unknown>): PlaylistState {
		const newState = { ...DEFAULT_STATE };

		if (Array.isArray(oldData.favorites)) {
			newState.systemPlaylists.favorites.words = oldData.favorites.map(
				(p: { id: string }) => p.id,
			);
		}
		if (Array.isArray(oldData.extra)) {
			newState.systemPlaylists.extra.words = oldData.extra.map(
				(p: { id: string }) => p.id,
			);
		}
		if (Array.isArray(oldData.mistakes)) {
			newState.systemPlaylists.mistakes.words = oldData.mistakes.map(
				(m: { pair: { id: string } }) => m.pair.id,
			);

			oldData.mistakes.forEach(
				(m: { pair: { id: string }; correctStreak: number }) => {
					newState.mistakeMetadata[m.pair.id] = m.correctStreak;
				},
			);
		}

		return newState;
	}

	function saveState() {
		if (browser) {
			state = { ...state, updatedAt: Date.now() };
			localStorageProvider.setJson(STORAGE_KEY, state);
			SyncService.uploadAll();
		}
	}

	if (browser) {
		window.addEventListener("storage", (e: StorageEvent) => {
			if (e.key === "slovko_" + STORAGE_KEY && e.newValue) {
				const result = PlaylistStateSchema.safeParse(JSON.parse(e.newValue));
				if (result.success) {
					state = result.data;
				}
			}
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

		/** Internal set for SyncService */
		_internalSet(newData: unknown) {
			if (!newData) return;

			try {
				// Validate and normalize incoming cloud data using Zod
				const validData = PlaylistStateSchema.parse(newData);
				state = validData;

				if (browser) {
					localStorageProvider.setJson(STORAGE_KEY, state);
				}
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
			const newPlaylist: Playlist = {
				id: crypto.randomUUID(),
				name,
				description,
				color,
				icon,
				isSystem: false,
				words: [],
				createdAt: Date.now(),
			};
			state.customPlaylists = [...state.customPlaylists, newPlaylist];
			saveState();
			return newPlaylist;
		},

		updatePlaylist(id: PlaylistId, data: Partial<Playlist>) {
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

				// Перевірка на конфлікт імен
				let finalName = data.name;
				const exists = this.allPlaylists.some((p) => p.name === finalName);
				if (exists) {
					finalName = `${finalName} (Import)`;
				}

				const newPlaylist = this.createPlaylist(
					finalName,
					data.description || "",
					data.color || "#3a8fd6",
					data.icon || "Bookmark",
				);

				if (newPlaylist) {
					this.updatePlaylist(newPlaylist.id, { words: data.words });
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
			if (browser) {
				localStorageProvider.removeItem(STORAGE_KEY);
				// Той самий неперфіксований легасі-ключ, що й у `loadState()` — фасад
				// до нього не дістає за побудовою. Без цього рядка `reset()` лишав би
				// старі дані, і наступне завантаження підняло б їх назад.
				// eslint-disable-next-line no-restricted-globals
				localStorage.removeItem(LEGACY_STORAGE_KEY);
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
