import { describe, expect, it } from "vitest";
import {
	PlaylistStateSchema,
	ProgressStateSchema,
	type PlaylistState,
} from "../../data/schemas";
import { mergePlaylists } from "./playlistMerge";
import { mergeProgress } from "./syncMerge";

const list = (id: string, words: string[] = [], name = id) => ({
	id,
	name,
	words,
	createdAt: 1,
});
function playlists(
	custom: ReturnType<typeof list>[],
	updatedAt: number,
	extra: Record<string, unknown> = {},
): PlaylistState {
	return PlaylistStateSchema.parse({
		customPlaylists: custom,
		updatedAt,
		...extra,
	});
}
const ids = (state: PlaylistState | null) =>
	state?.customPlaylists.map((p) => p.id);
const withFavorites = (words: string[]) => ({
	systemPlaylists: { favorites: list("favorites", words) },
});

describe("mergePlaylists", () => {
	it("гість із однією помилкою не стирає хмарні плейлисти, хоч його стан і новіший", () => {
		const guest = playlists([], 2000, {
			systemPlaylists: { mistakes: list("mistakes", ["cat"]) },
			mistakeMetadata: { cat: 0 },
		});
		const cloud = playlists([list("a", ["x"]), list("b")], 1000, {
			systemPlaylists: { favorites: list("favorites", ["house"]) },
		});
		const merged = mergePlaylists(guest, cloud, null);
		expect(ids(merged)).toEqual(["a", "b"]);
		expect(merged?.systemPlaylists.favorites.words).toEqual(["house"]);
		expect(merged?.systemPlaylists.mistakes.words).toEqual(["cat"]);
	});

	it("новіша хмара не стирає плейлист, створений тут і ще не відправлений", () => {
		const base = playlists([list("a")], 1);
		const local = playlists([list("a"), list("mine")], 100);
		const cloud = playlists([list("a")], 9000);
		expect(ids(mergePlaylists(local, cloud, base))).toEqual(["a", "mine"]);
	});

	it("видалене тут не воскресає з хмари, видалене там зникає тут", () => {
		const base = playlists([list("here"), list("there"), list("both")], 1);
		const local = playlists([list("there"), list("both")], 5);
		const cloud = playlists([list("here"), list("both")], 4);
		expect(ids(mergePlaylists(local, cloud, base))).toEqual(["both"]);
	});

	it("плейлист, який на іншому боці змінили після видалення, лишається", () => {
		const base = playlists([list("a", ["x"])], 1);
		const local = playlists([], 5);
		const cloud = playlists([list("a", ["x", "new"])], 4);
		expect(ids(mergePlaylists(local, cloud, base))).toEqual(["a"]);
	});

	it("слова зливаються поелементно, і прибране з обраного не повертається", () => {
		const base = playlists([], 1, withFavorites(["one", "two"]));
		const local = playlists([], 5, withFavorites(["two", "local"]));
		const cloud = playlists([], 4, withFavorites(["one", "two", "cloud"]));
		expect(
			mergePlaylists(local, cloud, base)?.systemPlaylists.favorites.words,
		).toEqual(["two", "local", "cloud"]);
	});

	it("нова назва перемагає стару з будь-якого боку", () => {
		const base = playlists([list("a", [], "old")], 1);
		const renamed = playlists([list("a", [], "new")], 2);
		const untouched = playlists([list("a", ["w"], "old")], 9);
		for (const [l, c] of [
			[renamed, untouched],
			[untouched, renamed],
		]) {
			const merged = mergePlaylists(l, c, base)?.customPlaylists[0];
			expect(merged).toMatchObject({ name: "new", words: ["w"] });
		}
	});

	it("порядок полів не вважається зміною: Firestore віддає їх за абеткою", () => {
		const base = playlists([list("a", ["x"])], 1);
		const reordered = {
			...base,
			customPlaylists: base.customPlaylists.map(
				(p) =>
					Object.fromEntries(
						Object.entries(p).reverse(),
					) as unknown as typeof p,
			),
		};
		expect(ids(mergePlaylists(reordered, playlists([], 9), base))).toEqual([]);
	});

	it("зіпсована хмара — це не порожня хмара", () => {
		const errors: string[] = [];
		const broken = { customPlaylists: [{ id: 5 }] } as unknown as PlaylistState;
		expect(
			mergePlaylists(playlists([], 1), broken, null, (m) => errors.push(m)),
		).toBeNull();
		expect(errors).toHaveLength(1);
	});
});

describe("mergeProgress", () => {
	const progress = (value: Record<string, unknown>) =>
		ProgressStateSchema.parse({ lastUpdated: 1, firstSeenDate: 1, ...value });
	const old = progress({
		streak: 30,
		bestStreak: 30,
		dailyCorrect: 50,
		lastCorrectDate: "2026-12-01",
		lastStreakUpdateDate: "2026-12-01",
	});
	const fresh = progress({
		streak: 1,
		bestStreak: 1,
		dailyCorrect: 11,
		lastCorrectDate: "2026-12-10",
		lastStreakUpdateDate: "2026-12-10",
	});

	it.each([
		["місцеве новіше", fresh, old],
		["хмара новіша", old, fresh],
	])("перервана серія не воскресає: %s", (_name, local, cloud) => {
		expect(mergeProgress(local, cloud)).toMatchObject({
			streak: 1,
			dailyCorrect: 11,
			bestStreak: 30,
			lastCorrectDate: "2026-12-10",
			lastStreakUpdateDate: "2026-12-10",
		});
	});

	it("за той самий день береться більше з двох", () => {
		const other = progress({ ...fresh, dailyCorrect: 20, streak: 3 });
		expect(mergeProgress(fresh, other)).toMatchObject({
			streak: 3,
			dailyCorrect: 20,
		});
	});

	it("пристрій без жодного дня бере серію з хмари", () => {
		expect(mergeProgress(progress({}), old)).toMatchObject({
			streak: 30,
			dailyCorrect: 50,
			lastCorrectDate: "2026-12-01",
		});
	});
});
