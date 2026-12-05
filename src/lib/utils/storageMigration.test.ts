// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../services/logService.svelte", () => ({
	logService: { log: vi.fn(), error: vi.fn() },
}));

afterEach(() => {
	vi.unstubAllGlobals();
	vi.doUnmock("../services/storagePrefix");
	vi.resetModules();
});

async function loadMigration(env: "dev" | "prod") {
	vi.resetModules();
	const STORAGE_PREFIX = env === "dev" ? "slovko-dev_" : "slovko_";
	vi.doMock("../services/storagePrefix", () => ({
		STORAGE_ENV: env,
		STORAGE_PREFIX,
	}));
	const migration = await import("./storageMigration");
	return { ...migration, STORAGE_PREFIX };
}

describe("legacy storage migration", () => {
	it("copies legacy values without deleting shared keys or overwriting newer values", async () => {
		const { migrateStorageKeys, STORAGE_PREFIX } = await loadMigration("prod");
		const data = new Map([
			["app_cache_version", "old"],
			["wordApp_settings", "legacy"],
			[STORAGE_PREFIX + "settings", "new"],
		]);
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => data.set(key, value),
		};
		vi.stubGlobal("window", { localStorage: store });
		vi.stubGlobal("localStorage", store);
		migrateStorageKeys();
		expect(data.get(STORAGE_PREFIX + "app_cache_version")).toBe("old");
		expect(data.get("app_cache_version")).toBe("old");
		expect(data.get("wordApp_settings")).toBe("legacy");
		expect(data.get(STORAGE_PREFIX + "settings")).toBe("new");
		data.set("app_cache_version", "later");
		migrateStorageKeys();
		expect(data.get(STORAGE_PREFIX + "app_cache_version")).toBe("old");
	});

	it("does not mark a failed migration, and retries", async () => {
		const { migrateStorageKeys, STORAGE_PREFIX } = await loadMigration("prod");
		const data = new Map([["app_cache_version", "old"]]);
		let blocked = true;
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => {
				if (blocked) throw new Error("quota");
				data.set(key, value);
			},
		};
		vi.stubGlobal("window", { localStorage: store });
		vi.stubGlobal("localStorage", store);
		expect(() => migrateStorageKeys()).not.toThrow();
		expect(data.has(STORAGE_PREFIX + "__migrated_v1")).toBe(false);
		blocked = false;
		migrateStorageKeys();
		expect(data.get(STORAGE_PREFIX + "app_cache_version")).toBe("old");
		expect(data.get("app_cache_version")).toBe("old");
	});

	it("dev does not copy shared legacy keys into its namespace", async () => {
		const { migrateStorageKeys, STORAGE_PREFIX } = await loadMigration("dev");
		const data = new Map([
			["wordApp_settings", "production"],
			["playlists", JSON.stringify({ favorites: [] })],
		]);
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => data.set(key, value),
		};
		vi.stubGlobal("window", { localStorage: store });
		vi.stubGlobal("localStorage", store);

		migrateStorageKeys();
		expect(data.has(STORAGE_PREFIX + "settings")).toBe(false);
		expect(data.has(STORAGE_PREFIX + "__migrated_v1")).toBe(false);
		expect(data.has("wordApp_settings")).toBe(true);
		expect(data.has("playlists")).toBe(true);
	});

	it("reads the old playlists key through migration and leaves it intact", async () => {
		const { readLegacyPlaylists } = await loadMigration("prod");
		const data = new Map([["playlists", JSON.stringify({ favorites: [] })]]);
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => data.set(key, value),
		};
		vi.stubGlobal("window", { localStorage: store });
		vi.stubGlobal("localStorage", store);

		expect(readLegacyPlaylists()).toEqual({ favorites: [] });
		expect(data.get("playlists")).toBe(JSON.stringify({ favorites: [] }));
	});

	it("rejects malformed or non-object legacy playlists", async () => {
		const { readLegacyPlaylists } = await loadMigration("prod");
		const data = new Map([["playlists", "[]"]]);
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
		};
		vi.stubGlobal("window", { localStorage: store });
		vi.stubGlobal("localStorage", store);

		expect(readLegacyPlaylists()).toBeNull();
	});
});
