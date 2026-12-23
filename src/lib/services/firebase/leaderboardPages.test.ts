import { beforeEach, expect, it, vi } from "vitest";

const { getDocs } = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock("./serverReads", () => ({ readDocs: getDocs }));
vi.mock("./sdk", () => ({
	limit: (count: number) => ({ limit: count }),
	startAfter: (entry: unknown) => ({ after: entry }),
	query: (base: unknown, ...constraints: object[]) =>
		Object.assign({ base }, ...constraints),
}));

import { PROFILES_PAGE, readRankedProfiles } from "./leaderboardPages";

const profile = (id: string, attempts: number) => ({
	id,
	data: () => ({ totalAttempts: attempts }),
});
const newcomers = (count: number, from = 0) =>
	Array.from({ length: count }, (_, i) => profile(`new${from + i}`, 1));
const enough = (data: { totalAttempts?: number }) =>
	(data.totalAttempts ?? 0) >= 100;
const read = (wanted = 20) =>
	readRankedProfiles("ranked" as never, wanted, enough);

beforeEach(() => {
	getDocs.mockReset();
});

it("гортає далі, коли верх зайняли новачки зі ста відсотками", async () => {
	const first = newcomers(PROFILES_PAGE);
	getDocs
		.mockResolvedValueOnce({ docs: first })
		.mockResolvedValueOnce({ docs: [profile("veteran", 500)] });
	expect((await read()).map((entry) => entry.id)).toContain("veteran");
	expect(getDocs.mock.calls[1][0]).toMatchObject({
		after: first.at(-1),
		limit: PROFILES_PAGE,
	});
});

it("зупиняється на першій сторінці, коли придатних досить", async () => {
	getDocs.mockResolvedValue({
		docs: Array.from({ length: PROFILES_PAGE }, (_, i) =>
			profile(`v${i}`, 500),
		),
	});
	await read();
	expect(getDocs).toHaveBeenCalledOnce();
});

it("не гортає без кінця, коли придатних немає взагалі", async () => {
	getDocs.mockImplementation(async () => ({ docs: newcomers(PROFILES_PAGE) }));
	await read();
	expect(getDocs).toHaveBeenCalledTimes(5);
});
