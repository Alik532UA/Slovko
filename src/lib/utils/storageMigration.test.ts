// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { migrateStorageKeys } from "./storageMigration";

vi.mock("../services/logService.svelte", () => ({
	logService: { log: vi.fn() },
}));

afterEach(() => vi.unstubAllGlobals());

describe("legacy storage migration", () => {
	it("copies legacy values without deleting shared keys or overwriting newer values", () => {
		const data = new Map([
			["app_cache_version", "old"],
			["wordApp_settings", "legacy"],
			["slovko_settings", "new"],
		]);
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => data.set(key, value),
		};
		vi.stubGlobal("window", {});
		vi.stubGlobal("localStorage", store);
		migrateStorageKeys();
		expect(data.get("slovko_app_cache_version")).toBe("old");
		expect(data.get("app_cache_version")).toBe("old");
		expect(data.get("wordApp_settings")).toBe("legacy");
		expect(data.get("slovko_settings")).toBe("new");
		data.set("app_cache_version", "later");
		migrateStorageKeys();
		expect(data.get("slovko_app_cache_version")).toBe("old");
	});

	it("does not mark a failed migration, and retries", () => {
		const data = new Map([["app_cache_version", "old"]]);
		let blocked = true;
		const store = {
			getItem: (key: string) => data.get(key) ?? null,
			setItem: (key: string, value: string) => {
				if (blocked) throw new Error("quota");
				data.set(key, value);
			},
		};
		vi.stubGlobal("window", {});
		vi.stubGlobal("localStorage", store);
		expect(() => migrateStorageKeys()).not.toThrow();
		expect(data.has("slovko___migrated_v1")).toBe(false);
		blocked = false;
		migrateStorageKeys();
		expect(data.get("slovko_app_cache_version")).toBe("old");
		expect(data.get("app_cache_version")).toBe("old");
	});
});
