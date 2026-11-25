import { beforeEach, describe, expect, it, vi } from "vitest";

const {
	mockSendSignal,
	mockWatchDiscovery,
	mockWatchStatus,
	mockWatchInbox,
	mockAnnounceOnline,
	mockEnterDiscovery,
	mockLeaveDiscovery,
	mockDropSignal,
	mockAuthUser,
} = vi.hoisted(() => ({
	mockSendSignal: vi.fn(),
	mockWatchDiscovery: vi.fn(),
	mockWatchStatus: vi.fn(),
	mockWatchInbox: vi.fn(),
	mockAnnounceOnline: vi.fn(),
	mockEnterDiscovery: vi.fn(),
	mockLeaveDiscovery: vi.fn(),
	mockDropSignal: vi.fn(),
	mockAuthUser: { uid: "me-123" as string } as { uid: string } | null,
}));

vi.mock("./presenceRtdb", () => ({
	announceOnline: mockAnnounceOnline,
	dropSignal: mockDropSignal,
	enterDiscovery: mockEnterDiscovery,
	leaveDiscovery: mockLeaveDiscovery,
	sendSignal: mockSendSignal,
	watchDiscovery: mockWatchDiscovery,
	watchInbox: mockWatchInbox,
	watchStatus: mockWatchStatus,
}));

vi.mock("./config", () => ({
	getAuthInstance: () => ({ currentUser: mockAuthUser }),
}));

vi.mock("../../services/logService.svelte", () => ({
	logService: {
		log: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
	},
}));

import { PresenceService } from "./PresenceService.svelte";

describe("PresenceService", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockWatchStatus.mockImplementation(() => vi.fn());
		mockWatchInbox.mockImplementation(() => vi.fn());
		mockWatchDiscovery.mockImplementation(() => vi.fn());
		PresenceService.goOffline("me-123");
	});

	it("ignores sendWave to self or empty target", async () => {
		await PresenceService.sendWave("", { name: "Me", photoURL: null });
		await PresenceService.sendWave("me-123", { name: "Me", photoURL: null });
		expect(mockSendSignal).not.toHaveBeenCalled();
	});

	it("rolls back wave throttle and interaction state when sendSignal fails", async () => {
		PresenceService.openInteractionMenu("friend-1", {
			name: "Friend",
			photoURL: null,
		});
		mockSendSignal.mockRejectedValueOnce(new Error("network"));

		await PresenceService.sendWave(
			"friend-1",
			{ name: "Me", photoURL: null },
			"manual_menu-friend-1",
		);

		const interaction = PresenceService.interactions.find(
			(item) => item.id === "manual_menu-friend-1",
		);
		expect(interaction?.state).toBe("expanded");

		// Оскільки cooldown відкотився при помилці, повторна спроба не має блокуватись
		mockSendSignal.mockResolvedValueOnce(undefined);
		await PresenceService.sendWave(
			"friend-1",
			{ name: "Me", photoURL: null },
			"manual_menu-friend-1",
		);
		expect(mockSendSignal).toHaveBeenCalledTimes(2);
	});

	it("unsubscribes previous discovery listener when re-subscribing", () => {
		const unsub1 = vi.fn();
		const unsub2 = vi.fn();
		mockWatchDiscovery.mockReturnValueOnce(unsub1).mockReturnValueOnce(unsub2);

		const stop1 = PresenceService.subscribeToDiscovery(() => {});
		const stop2 = PresenceService.subscribeToDiscovery(() => {});

		expect(unsub1).toHaveBeenCalledTimes(1);
		stop2();
		expect(unsub2).toHaveBeenCalledTimes(1);
		stop1();
	});

	it("tears down background listeners when limitBackgroundTracking receives empty list", () => {
		const unsubA = vi.fn();
		const unsubB = vi.fn();
		mockWatchStatus.mockReturnValueOnce(unsubA).mockReturnValueOnce(unsubB);

		PresenceService.limitBackgroundTracking(["u1", "u2"], 20);
		PresenceService.limitBackgroundTracking([], 20);

		expect(unsubA).toHaveBeenCalledTimes(1);
		expect(unsubB).toHaveBeenCalledTimes(1);
	});
});
