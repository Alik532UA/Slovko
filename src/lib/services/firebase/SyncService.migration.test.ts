// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";

/** Маленька база: документи за шляхом, перший запис відмовляє. */
const cloud = vi.hoisted(() => ({
	docs: new Map<string, Record<string, unknown>>(),
	listeners: [] as (() => void)[],
	failures: 1,
}));
const progress = vi.hoisted(() => ({ value: {} as object }));

vi.mock("./config", () => ({
	getDb: () => "db",
	currentUser: () => ({ uid: "me", displayName: "Я", isAnonymous: false }),
}));
vi.mock("./sdk", () => {
	type Ref = { path: string; collection?: boolean };
	const path = (parts: unknown[]) =>
		parts
			.map((part) => (part as Ref).path ?? part)
			.filter((part) => part !== "db")
			.join("/");
	const read = (ref: Ref) => ({
		exists: () => cloud.docs.has(ref.path),
		data: () => structuredClone(cloud.docs.get(ref.path)),
		metadata: { fromCache: false },
	});
	const list = (ref: Ref) => ({
		docs: [...cloud.docs.keys()]
			.filter((key) => key.startsWith(`${ref.path}/`))
			.map((key) => read({ path: key })),
		metadata: { fromCache: false },
		empty: true,
	});
	return {
		collection: (...parts: unknown[]) => ({
			path: path(parts),
			collection: true,
		}),
		doc: (...parts: unknown[]) => ({ path: path(parts) }),
		getDoc: async (ref: Ref) => read(ref),
		getDocs: async (ref: Ref) => list(ref),
		query: (ref: Ref) => ref,
		limit: () => null,
		serverTimestamp: () => 0,
		deleteField: () => undefined,
		updateDoc: async () => undefined,
		onSnapshot: (ref: Ref, _: object, next: (snap: unknown) => void) => {
			const emit = () => next(ref.collection ? list(ref) : read(ref));
			cloud.listeners.push(emit);
			emit();
			return () => undefined;
		},
		writeBatch: () => {
			const writes: (() => void)[] = [];
			return {
				set: (ref: Ref, data: Record<string, unknown>) =>
					writes.push(() =>
						cloud.docs.set(ref.path, { ...cloud.docs.get(ref.path), ...data }),
					),
				delete: (ref: Ref) => writes.push(() => cloud.docs.delete(ref.path)),
				commit: async () => {
					if (cloud.failures-- > 0) throw new Error("network");
					writes.forEach((write) => write());
				},
			};
		},
	};
});
vi.mock("../../controllers/SettingsStore.svelte", () => ({
	settingsStore: { value: {}, _internalUpdate: vi.fn() },
}));
vi.mock("../../controllers/ProgressStore.svelte", () => ({
	progressStore: {
		get value() {
			return progress.value;
		},
		todayActivity: { date: "2000-01-01" },
		_internalSet: vi.fn(),
		_internalSetActivity: vi.fn(),
	},
}));
vi.mock("../../controllers/FriendsStore.svelte", () => ({
	friendsStore: { checkFollowerNotifications: vi.fn() },
}));
vi.mock("../../controllers/StatisticsState.svelte", () => ({
	statisticsState: {},
}));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("після збою міграції повтор сам доносить усі плейлисти в хмару", async () => {
	const { ProgressStateSchema } = await import("../../data/schemas");
	progress.value = ProgressStateSchema.parse({});
	const old = (id: string) => ({ id, name: id, words: ["cat"], createdAt: 1 });
	cloud.docs.set("users/me", {
		playlists: { customPlaylists: [old("one"), old("two")] },
	});
	const { SyncService } = await import("./SyncService.svelte");
	SyncService.isOnline = true;

	SyncService.init("me");
	await vi.advanceTimersByTimeAsync(0);
	expect(SyncService.status).toBe("error");
	expect(cloud.docs.has("users/me/playlists_v2/one")).toBe(false);

	await vi.advanceTimersByTimeAsync(20_000);
	expect(SyncService.status).toBe("up-to-date");
	expect(cloud.docs.get("users/me/playlists_v2/one")).toMatchObject(old("one"));
	expect(cloud.docs.get("users/me/playlists_v2/two")).toMatchObject(old("two"));
	expect(cloud.docs.get("users/me")).toMatchObject({
		playlists: { dbVersion: 2 },
	});
	SyncService.stop();
});
