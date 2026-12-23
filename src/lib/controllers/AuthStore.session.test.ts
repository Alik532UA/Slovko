// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	onUser: null as ((user: unknown) => void) | null,
	resetUserSpecificData: vi.fn(),
	clearNotifications: vi.fn(),
	friendsInit: vi.fn(),
	syncInit: vi.fn(),
	updateProfile: vi.fn(),
}));
vi.mock("$app/env", () => ({ browser: true }));
vi.mock("../services/logService.svelte", () => ({
	logService: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../services/firebase/AuthService", () => ({
	AuthService: {
		init: (onUser: (user: unknown) => void) => (mocks.onUser = onUser),
		updateProfile: mocks.updateProfile,
	},
}));
vi.mock("../services/firebase/SyncService.svelte", () => ({
	SyncService: { init: mocks.syncInit, stop: vi.fn() },
}));
vi.mock("../services/firebase/FriendsService", () => ({
	FriendsService: { clearCache: vi.fn(), updatePublicProfile: vi.fn() },
}));
vi.mock("../services/firebase/PresenceService.svelte", () => ({
	PresenceService: { init: vi.fn(), goOffline: vi.fn() },
}));
vi.mock("./FriendsStore.svelte", () => ({
	friendsStore: { init: mocks.friendsInit, stop: vi.fn(), reset: vi.fn() },
}));
vi.mock("./StatisticsState.svelte", () => ({
	statisticsState: { clearCache: vi.fn() },
}));
vi.mock("./NotificationStore.svelte", () => ({
	notificationStore: { clear: mocks.clearNotifications },
}));
vi.mock("./SettingsStore.svelte", () => ({
	settingsStore: { resetUserSpecificData: mocks.resetUserSpecificData },
}));

const user = (uid: string, displayName = "Ім'я") => ({
	uid,
	displayName,
	email: null,
	photoURL: null,
	isAnonymous: false,
	providerData: [],
});

beforeEach(() => vi.clearAllMocks());

it("скидає дані лише тоді, коли змінився uid", async () => {
	const { authStore } = await import("./AuthStore.svelte");
	mocks.onUser?.(user("a"));
	expect(mocks.resetUserSpecificData).toHaveBeenCalledTimes(1);

	mocks.onUser?.(user("a"));
	mocks.updateProfile.mockResolvedValue(user("a", "Нове"));
	await authStore.updateProfile("Нове");
	expect(authStore.displayName).toBe("Нове");
	expect(mocks.resetUserSpecificData).toHaveBeenCalledTimes(1);
	expect(mocks.clearNotifications).toHaveBeenCalledTimes(1);
	expect(mocks.friendsInit).toHaveBeenCalledTimes(1);
	expect(mocks.syncInit).toHaveBeenCalledTimes(1);

	mocks.onUser?.(user("b"));
	expect(mocks.resetUserSpecificData).toHaveBeenCalledTimes(2);
	expect(mocks.syncInit).toHaveBeenLastCalledWith("b");
});
