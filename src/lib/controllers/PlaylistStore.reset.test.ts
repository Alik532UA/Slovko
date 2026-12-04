// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";

vi.mock("$app/env", () => ({ browser: true }));
vi.mock("../services/firebase/SyncService.svelte", () => ({
	SyncService: { uploadAll: vi.fn() },
}));
vi.mock("./SettingsStore.svelte", () => ({ settingsStore: {} }));
vi.mock("../services/logService.svelte", () => ({
	logService: { error: vi.fn(), log: vi.fn() },
}));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.doUnmock("../services/storagePrefix");
	vi.resetModules();
});

it("reset preserves the shared legacy key and does not restore it after reload", async () => {
	vi.doMock("../services/storagePrefix", () => ({
		STORAGE_ENV: "prod",
		STORAGE_PREFIX: "slovko_",
	}));
	const data = new Map([
		["playlists", JSON.stringify({ favorites: [{ id: "legacy" }] })],
	]);
	const store = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key),
	};
	vi.stubGlobal("window", { localStorage: store, addEventListener: vi.fn() });
	vi.stubGlobal("localStorage", store);
	const { STORAGE_ENV, STORAGE_PREFIX } = await import("../services/storagePrefix");
	expect(STORAGE_ENV).toBe("prod");
	const { playlistStore } = await import("./PlaylistStore.svelte");
	expect(playlistStore.systemPlaylists.favorites.words).toContain("legacy");
	playlistStore.reset();
	expect(data.has("playlists")).toBe(true);
	expect(data.has(STORAGE_PREFIX + "playlists_v2")).toBe(true);
	vi.resetModules();
	const reloaded = await import("./PlaylistStore.svelte");
	expect(reloaded.playlistStore.systemPlaylists.favorites.words).toEqual([]);
});

it("development does not claim the shared unprefixed legacy key", async () => {
	vi.doMock("../services/storagePrefix", () => ({
		STORAGE_ENV: "dev",
		STORAGE_PREFIX: "slovko-dev_",
	}));
	const data = new Map([
		["playlists", JSON.stringify({ favorites: [{ id: "production" }] })],
	]);
	const store = {
		getItem: (key: string) => data.get(key) ?? null,
		setItem: (key: string, value: string) => data.set(key, value),
		removeItem: (key: string) => data.delete(key),
	};
	vi.stubGlobal("window", { localStorage: store, addEventListener: vi.fn() });
	vi.stubGlobal("localStorage", store);

	const { playlistStore } = await import("./PlaylistStore.svelte");

	expect(playlistStore.systemPlaylists.favorites.words).toEqual([]);
	expect(data.has("playlists")).toBe(true);
	expect(data.has("slovko-dev_playlists_v2")).toBe(false);
});
