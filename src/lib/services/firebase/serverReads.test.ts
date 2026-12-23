import { beforeEach, describe, expect, it, vi } from "vitest";

const { getDocs } = vi.hoisted(() => ({ getDocs: vi.fn() }));
vi.mock("./sdk", () => ({
	getDocs,
	collection: vi.fn(),
	query: vi.fn(),
	where: vi.fn(),
	orderBy: vi.fn(),
	limit: vi.fn(),
	startAfter: vi.fn(),
}));
vi.mock("./config", () => ({
	getDb: vi.fn(),
	currentUser: () => ({ uid: "me" }),
}));
vi.mock("../../controllers/AuthStore.svelte", () => ({
	authStore: { user: { uid: "me" }, isGuest: false },
}));
vi.mock("../../services/logService.svelte", () => ({
	logService: {
		log: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		logToRemote: vi.fn(),
	},
}));

import { FriendsService } from "./FriendsService";

const empty = (fromCache: boolean) => ({
	docs: [],
	empty: true,
	metadata: { fromCache },
});

beforeEach(() => {
	getDocs.mockReset();
});

describe.each([
	["підписки", () => FriendsService.getFollowing()],
	["підписники", () => FriendsService.getFollowers()],
	["лідери", () => FriendsService.getLeaderboard("accuracy")],
	["пошук", () => FriendsService.searchUsers("a@example.com")],
])("%s", (_label, read) => {
	it("збій бази не вдає порожнього списку", async () => {
		getDocs.mockImplementation(async () => {
			throw new Error("unavailable");
		});
		await expect(read()).rejects.toThrow("unavailable");
	});

	it("порожній кеш без мережі — теж збій", async () => {
		getDocs.mockResolvedValue(empty(true));
		await expect(read()).rejects.toThrow("NETWORK_ERROR");
	});
});

it("порожня відповідь бази лишається порожнім списком", async () => {
	getDocs.mockResolvedValue(empty(false));
	expect(await FriendsService.getFollowing()).toEqual([]);
});
