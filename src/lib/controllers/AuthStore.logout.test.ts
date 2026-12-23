// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";

const { flush, resetLocalData, signOut } = vi.hoisted(() => ({
	flush: vi.fn(),
	resetLocalData: vi.fn(),
	signOut: vi.fn(),
}));
vi.mock("../services/firebase/SyncService.svelte", () => ({
	SyncService: { flush, resetLocalData },
}));
vi.mock("../services/firebase/AuthService", () => ({
	AuthService: { logout: signOut, init: vi.fn(), subscribe: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

it("не стирає пристрій, доки остання відправка не вдалася", async () => {
	const { authStore } = await import("./AuthStore.svelte");
	flush.mockResolvedValue(false);
	expect(await authStore.logout()).toBe(false);
	expect(resetLocalData).not.toHaveBeenCalled();
	expect(signOut).not.toHaveBeenCalled();
});

it("виходить після вдалої відправки або за свідомою згодою втратити зміни", async () => {
	const { authStore } = await import("./AuthStore.svelte");
	flush.mockResolvedValue(true);
	expect(await authStore.logout()).toBe(true);
	flush.mockResolvedValue(false);
	expect(await authStore.logout(true)).toBe(true);
	expect(resetLocalData).toHaveBeenCalledTimes(2);
	expect(signOut).toHaveBeenCalledTimes(2);
});

it("невдалий вихід не стирає даних і доходить до викликача", async () => {
	const { authStore } = await import("./AuthStore.svelte");
	flush.mockResolvedValue(true);
	signOut.mockRejectedValueOnce(new Error("network"));
	await expect(authStore.logout()).rejects.toThrow("network");
	expect(resetLocalData).not.toHaveBeenCalled();
});
