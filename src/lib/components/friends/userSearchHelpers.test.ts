import { describe, expect, it } from "vitest";
import {
	createLatestRequestTracker,
	resolveDiscoveryDisplayName,
} from "./userSearchHelpers";

describe("userSearchHelpers", () => {
	it("marks older request generations as stale when a newer request starts or resets", () => {
		const tracker = createLatestRequestTracker();
		const first = tracker.next();
		expect(tracker.isCurrent(first)).toBe(true);

		const second = tracker.next();
		expect(tracker.isCurrent(first)).toBe(false);
		expect(tracker.isCurrent(second)).toBe(true);

		tracker.invalidate();
		expect(tracker.isCurrent(second)).toBe(false);
	});

	it("falls back to email local-part or User when displayName is empty", () => {
		expect(
			resolveDiscoveryDisplayName({
				displayName: "Olena",
				email: "olena@example.com",
			}),
		).toBe("Olena");
		expect(
			resolveDiscoveryDisplayName({
				displayName: null,
				email: "ivan@example.com",
			}),
		).toBe("ivan");
		expect(
			resolveDiscoveryDisplayName({
				displayName: "",
				email: null,
			}),
		).toBe("User");
	});
});
