// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	onUser: null as ((user: unknown) => void) | null,
	resetUserSpecificData: vi.fn(),
	clearNotifications: vi.fn(),
	friendsInit: vi.fn(),
	syncInit: vi.fn(),
	updateProfile: vi.fn(),
	linkWithEmail: vi.fn(),
	linkWithGoogle: vi.fn(),
	signInWithEmail: vi.fn(),
	updatePublicProfile: vi.fn(),
}));
vi.mock("$app/env", () => ({ browser: true }));
vi.mock("../services/logService.svelte", () => ({
	logService: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("../services/firebase/AuthService", () => ({
	AuthService: {
		init: (onUser: (user: unknown) => void) => (mocks.onUser = onUser),
		updateProfile: mocks.updateProfile,
		linkWithEmail: mocks.linkWithEmail,
		linkWithGoogle: mocks.linkWithGoogle,
		signInWithEmail: mocks.signInWithEmail,
	},
}));
vi.mock("../services/firebase/SyncService.svelte", () => ({
	SyncService: { init: mocks.syncInit, stop: vi.fn() },
}));
vi.mock("../services/firebase/FriendsService", () => ({
	FriendsService: {
		clearCache: vi.fn(),
		updatePublicProfile: mocks.updatePublicProfile,
	},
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

it("оновлює стан на прив'язці з тим самим uid без onAuthStateChanged і не скидає дані", async () => {
	const { authStore } = await import("./AuthStore.svelte");

	mocks.onUser?.({
		uid: "anon-1",
		displayName: null,
		email: null,
		photoURL: null,
		isAnonymous: true,
		providerData: [],
	});
	expect(authStore.isGuest).toBe(true);
	vi.clearAllMocks();

	// Анонім прив'язує пошту — uid той самий, onAuthStateChanged не спрацьовує.
	mocks.linkWithEmail.mockResolvedValue({
		uid: "anon-1",
		displayName: null,
		email: "user@example.com",
		photoURL: null,
		isAnonymous: false,
		providerData: [{ providerId: "password", photoURL: null }],
	});
	await authStore.registerWithEmail("user@example.com", "secret123");
	expect(authStore.isGuest).toBe(false);
	expect(authStore.email).toBe("user@example.com");
	expect(mocks.resetUserSpecificData).not.toHaveBeenCalled();

	// Прив'язка Google до акаунта з поштою — той самий uid, фото оновлюється.
	mocks.linkWithGoogle.mockResolvedValue({
		uid: "anon-1",
		displayName: "Олег",
		email: "user@example.com",
		photoURL: "https://example.com/avatar.png",
		isAnonymous: false,
		providerData: [
			{ providerId: "password", photoURL: null },
			{ providerId: "google.com", photoURL: "https://example.com/google.png" },
		],
	});
	await authStore.loginWithGoogle();
	expect(authStore.originalPhotoURL).toBe("https://example.com/google.png");
	expect(authStore.displayName).toBe("Олег");
	expect(mocks.resetUserSpecificData).not.toHaveBeenCalled();
});

it("signInWithEmail не передає гостьове ім'я, а registerWithEmail передає", async () => {
	const { authStore } = await import("./AuthStore.svelte");

	mocks.onUser?.(null);
	await authStore.setDisplayName("Гість");
	expect(authStore.displayName).toBe("Гість");

	// Вхід в існуючий акаунт без імені не повинен перезаписувати його гостьовим.
	mocks.signInWithEmail.mockResolvedValue({
		uid: "existing",
		displayName: null,
		email: "old@example.com",
		photoURL: null,
		isAnonymous: false,
		providerData: [{ providerId: "password", photoURL: null }],
	});
	await authStore.signInWithEmail("old@example.com", "secret123");
	expect(mocks.updateProfile).not.toHaveBeenCalled();
	expect(authStore.displayName).toBeNull();

	// Вихід → нове гостьове ім'я → реєстрація: ім'я переїжджає в новий акаунт.
	mocks.onUser?.(null);
	await authStore.setDisplayName("Нове Ім'я");
	const registered = {
		uid: "fresh",
		displayName: null,
		email: "new@example.com",
		photoURL: null,
		isAnonymous: false,
		providerData: [{ providerId: "password", photoURL: null }],
	};
	mocks.linkWithEmail.mockResolvedValue(registered);
	mocks.updateProfile.mockResolvedValue({
		...registered,
		displayName: "Нове Ім'я",
	});
	await authStore.registerWithEmail("new@example.com", "secret123");
	expect(mocks.updateProfile).toHaveBeenCalledWith("Нове Ім'я");
	expect(authStore.displayName).toBe("Нове Ім'я");
});
