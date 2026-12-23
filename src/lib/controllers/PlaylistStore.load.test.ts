// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mergePlaylists } from "../services/firebase/playlistMerge";
import { PLAYLIST_LIMITS } from "../data/playlistLimits";
import { PlaylistStateSchema, type PlaylistState } from "../data/schemas";

vi.mock("$app/env", () => ({ browser: true }));
vi.mock("../services/firebase/SyncService.svelte", () => ({
	SyncService: { uploadAll: vi.fn() },
}));
vi.mock("./SettingsStore.svelte", () => ({ settingsStore: {} }));
vi.mock("../services/logService.svelte", () => ({
	logService: { error: vi.fn(), warn: vi.fn(), log: vi.fn() },
}));
vi.mock("../services/storagePrefix", () => ({
	STORAGE_ENV: "prod",
	STORAGE_PREFIX: "slovko_",
}));

const KEY = "slovko_playlists_v2";
const BACKUP = "slovko_playlists_v2_backup";
let data: Map<string, string>;
let otherTab: (event: { key: string; newValue: string }) => void;

const playlist = (id: string, extra: object = {}) => ({
	id,
	name: id,
	isSystem: false,
	words: ["cat"],
	createdAt: 1,
	...extra,
});
const system = {
	favorites: playlist("favorites", { isSystem: true, words: ["fav"] }),
	mistakes: playlist("mistakes", { isSystem: true, words: ["oops"] }),
	extra: playlist("extra", { isSystem: true, words: [] }),
};
const record = (customPlaylists: unknown[], extra: object = {}) => ({
	customPlaylists,
	systemPlaylists: system,
	mistakeMetadata: { oops: 1 },
	updatedAt: 5,
	dbVersion: 1,
	...extra,
});
const parsed = (value: object): PlaylistState =>
	PlaylistStateSchema.parse(value);

async function load(value?: unknown) {
	if (value !== undefined)
		data.set(KEY, typeof value === "string" ? value : JSON.stringify(value));
	vi.resetModules();
	return (await import("./PlaylistStore.svelte")).playlistStore;
}

beforeEach(() => {
	data = new Map();
	const localStorage = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key),
	};
	vi.stubGlobal("window", {
		localStorage,
		addEventListener: (_: string, listener: typeof otherTab) => {
			otherTab = listener;
		},
	});
});
afterEach(() => vi.unstubAllGlobals());

describe("завантаження пошкодженого запису", () => {
	it("вкорочує задовгі тексти, нічого не втрачаючи, і лишає сиру копію", async () => {
		const raw = record([
			playlist("long", {
				name: "н".repeat(51),
				description: "о".repeat(201),
				words: [{ id: "w", left: "л".repeat(201), right: "п" }],
			}),
			playlist("good"),
		]);
		const store = await load(raw);

		expect(store.customPlaylists.map((p) => p.id)).toEqual(["long", "good"]);
		expect(store.customPlaylists[0].name).toHaveLength(PLAYLIST_LIMITS.name);
		expect(store.isFavorite("fav")).toBe(true);
		expect(store.mistakeMetadata).toEqual({ oops: 1 });
		expect(data.get(BACKUP)).toBe(JSON.stringify(raw));
	});

	it("пропускає лише те, чого не прочитати, і решту зберігає", async () => {
		const store = await load(
			record([null, playlist("nameless", { name: 7 }), playlist("good")]),
		);
		expect(store.customPlaylists.map((p) => p.id)).toEqual(["good"]);
		expect(store.isFavorite("fav")).toBe(true);
		expect(data.has(BACKUP)).toBe(true);
	});

	it("зіпсоване оформлення не забирає слів", async () => {
		const store = await load(record([playlist("p", { color: 5 })]));
		expect(store.customPlaylists[0].words).toEqual(["cat"]);
	});

	it("цілий запис читається дослівно й копії не створює", async () => {
		const store = await load(record([playlist("good")]));
		expect(store.customPlaylists[0].name).toBe("good");
		expect(data.has(BACKUP)).toBe(false);
	});

	it("нечитний запис відкладає до того, як його перепишуть", async () => {
		const store = await load("{broken");
		store.createPlaylist("new");
		expect(data.get(BACKUP)).toBe("{broken");
	});

	it("вихід з акаунта прибирає й копію", async () => {
		const store = await load("{broken");
		store.reset();
		expect(data.has(BACKUP)).toBe(false);
	});
});

describe("хмара після невдалого завантаження", () => {
	const shared = record([playlist("lost", { name: "Хмарний" })]);
	const merged = (store: Awaited<ReturnType<typeof load>>) =>
		mergePlaylists(
			store.getSnapshotState(),
			parsed(shared),
			store.syncBaseFor("me"),
		);

	it.each([
		["пропущений плейліст", record([playlist("lost", { name: 7 })])],
		["зіпсовані системні", { ...shared, systemPlaylists: { favorites: 3 } }],
	])("%s не стає видаленням", async (_label, broken) => {
		const store = await load({
			...broken,
			syncBase: { uid: "me", state: shared },
		});
		const result = merged(store);
		expect(result?.customPlaylists.map((p) => p.id)).toEqual(["lost"]);
		expect(result?.systemPlaylists.favorites.words).toEqual(["fav"]);
	});

	it("вкорочений плейліст зберігає базу, тож справжнє видалення працює", async () => {
		const store = await load({
			...record([playlist("long", { name: "н".repeat(60) })]),
			syncBase: { uid: "me", state: shared },
		});
		expect(merged(store)?.customPlaylists.map((p) => p.id)).toEqual(["long"]);
	});

	it("хмарний стан із задовгою назвою зливається, а не блокує синхронізацію", () => {
		const local = parsed(record([playlist("mine")]));
		const cloud = record([playlist("long", { name: "н".repeat(60) })]);
		const result = mergePlaylists(local, cloud as never, null);
		expect(result?.customPlaylists.map((p) => p.id)).toEqual(["mine", "long"]);
	});
});

describe("запис з іншої вкладки", () => {
	it.each([
		["нерозбірний", "{broken"],
		["порожнє значення", "null"],
		["неповний", JSON.stringify({ customPlaylists: 3 })],
	])("%s не чіпає стану", async (_label, newValue) => {
		const store = await load(record([playlist("good")]));
		expect(() => otherTab({ key: KEY, newValue })).not.toThrow();
		expect(store.customPlaylists.map((p) => p.id)).toEqual(["good"]);
	});

	it("цілий приймається", async () => {
		const store = await load(record([playlist("good")]));
		otherTab({ key: KEY, newValue: JSON.stringify(record([playlist("b")])) });
		expect(store.customPlaylists.map((p) => p.id)).toEqual(["b"]);
	});
});

describe("запис у межах схеми", () => {
	it("створення й редагування вкорочують тексти", async () => {
		const store = await load();
		const { id } = store.createPlaylist("н".repeat(80), "о".repeat(300));
		store.updatePlaylist(id, {
			words: [{ id: "w", left: "л".repeat(300), right: "п" }],
		});
		const reloaded = await load();
		expect(reloaded.getPlaylist(id)?.name).toHaveLength(50);
		expect(reloaded.getPlaylist(id)?.description).toHaveLength(200);
		expect(data.has(BACKUP)).toBe(false);
	});

	it("імпорт лишає місце для позначки й не пропускає чужих типів", async () => {
		const store = await load();
		const file = { app: "Slovko", name: "н".repeat(50), words: ["cat"] };
		store.importFromData(JSON.stringify(file));
		const second = store.importFromData(JSON.stringify(file));
		expect(second?.name).toHaveLength(50);
		expect(second?.name.endsWith(" (Import)")).toBe(true);
		expect(
			store.importFromData(JSON.stringify({ ...file, name: 7 })),
		).toBeNull();
		await load();
		expect(data.has(BACKUP)).toBe(false);
	});

	it("вкорочення не розрізає емодзі навпіл", async () => {
		const store = await load();
		const { name } = store.createPlaylist("н".repeat(49) + "🙂");
		expect(name).toBe("н".repeat(49));
	});
});
