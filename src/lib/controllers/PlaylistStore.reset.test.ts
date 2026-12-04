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
	vi.resetModules();
});

it("reset preserves the shared legacy key and does not restore it after reload", async () => {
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
	const { playlistStore } = await import("./PlaylistStore.svelte");
	expect(playlistStore.systemPlaylists.favorites.words).toContain("legacy");
	playlistStore.reset();
	expect(data.has("playlists")).toBe(true);
	expect(data.has("slovko_playlists_v2")).toBe(true);
	vi.resetModules();
	const reloaded = await import("./PlaylistStore.svelte");
	expect(reloaded.playlistStore.systemPlaylists.favorites.words).toEqual([]);
});
