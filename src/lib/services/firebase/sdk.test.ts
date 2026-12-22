import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Завантажувач SDK: три обіцянки, на яких тримаються всі сервіси.
 *  1. До завантаження виклик КИДАЄ, а не мовчить.
 *  2. Відписка, зроблена до завантаження, скасовує ще не початі підписки.
 *  3. Невдале завантаження не запам'ятовується: мережа повернулася — пробуємо знову.
 */
vi.mock("../logService.svelte", () => ({
	logService: { log: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
const bundle = () => ({
	doc: (...args: unknown[]) => args,
	onSnapshot: vi.fn(),
});
/** Сам модуль мокається в кожному тесті: `vi.mock` закешував би перший результат. */
const network = (up: boolean) =>
	vi.doMock("./sdkBundle", () => {
		if (!up) throw new Error("offline");
		return bundle();
	});

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("відкладене завантаження Firebase SDK", () => {
	let online: (() => void) | null = null;

	beforeEach(() => {
		vi.resetModules();
		network(true);
		online = null;
		vi.stubGlobal("window", {
			addEventListener: (_: string, fn: () => void) => (online = fn),
			removeEventListener: () => (online = null),
		});
	});

	it("до завантаження виклик кидає, після — передає аргументи", async () => {
		const sdk = await import("./sdk");
		expect(() => sdk.doc({} as never, "users")).toThrow(/ще не завантажено/);
		await sdk.loadFirebase();
		expect(sdk.doc("db" as never, "users", "me")).toEqual([
			"db",
			"users",
			"me",
		]);
	});

	it("підписка починається після завантаження", async () => {
		const { whenFirebaseLoaded } = await import("./sdk");
		const stop = vi.fn();
		const subscribe = vi.fn(() => stop);
		const unsubscribe = whenFirebaseLoaded(subscribe);
		expect(subscribe).not.toHaveBeenCalled();
		await settle();
		expect(subscribe).toHaveBeenCalledOnce();
		unsubscribe();
		expect(stop).toHaveBeenCalledOnce();
	});

	it("відписка до завантаження скасовує підписку", async () => {
		const { whenFirebaseLoaded } = await import("./sdk");
		const subscribe = vi.fn(() => vi.fn());
		whenFirebaseLoaded(subscribe)();
		await settle();
		expect(subscribe).not.toHaveBeenCalled();
	});

	it("після невдачі пробує знову, коли з'являється мережа", async () => {
		network(false);
		const { whenFirebaseLoaded } = await import("./sdk");
		const subscribe = vi.fn(() => vi.fn());
		whenFirebaseLoaded(subscribe);
		await settle();
		expect(subscribe).not.toHaveBeenCalled();
		expect(online).not.toBeNull();
		network(true);
		online?.();
		await settle();
		expect(subscribe).toHaveBeenCalledOnce();
	});
});
