// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
	CACHE_PREFIX,
	cacheName,
	createWorker,
	getCachePrefix,
	isWithinAppScope,
	type Release,
	type WorkerRequest,
} from "./cache";

const ORIGIN = "https://alik532ua.github.io";
const BASE = "/Slovko";

const release: Release = {
	base: BASE,
	version: "2",
	build: [`${BASE}/_app/immutable/entry/start.A.js`, `${BASE}/_app/immutable/assets/0.B.css`],
	files: [
		`${BASE}/icon-192.png`,
		`${BASE}/app-version.json`,
		`${BASE}/images/background/bg-dark-v01.webp`,
	],
	prerendered: [`${BASE}/`, `${BASE}/manifest.json`],
};

class MemoryCache {
	readonly entries = new Map<string, Response>();
	static key(input: RequestInfo | URL, ignoreSearch = false) {
		const url = new URL(input instanceof Request ? input.url : String(input), ORIGIN);
		if (ignoreSearch) url.search = "";
		return url.href;
	}
	async match(input: RequestInfo | URL, options?: CacheQueryOptions) {
		const wanted = MemoryCache.key(input, options?.ignoreSearch);
		for (const [key, response] of this.entries) {
			if (MemoryCache.key(key, options?.ignoreSearch) === wanted) {
				return response.clone();
			}
		}
		return undefined;
	}
	async put(input: RequestInfo | URL, response: Response) {
		this.entries.set(MemoryCache.key(input), response);
	}
	async keys() {
		return [...this.entries.keys()].map((url) => new Request(url));
	}
}

class MemoryCaches {
	readonly stores = new Map<string, MemoryCache>();
	async open(name: string) {
		if (!this.stores.has(name)) this.stores.set(name, new MemoryCache());
		return this.stores.get(name)!;
	}
	async keys() {
		return [...this.stores.keys()];
	}
	async delete(name: string) {
		return this.stores.delete(name);
	}
	async has(name: string) {
		return this.stores.has(name);
	}
	async match() {
		return undefined;
	}
}

type Route = () => Response | Promise<Response>;

function setup(routes: Record<string, Route> = {}) {
	const caches = new MemoryCaches();
	const calls: { url: string; init?: RequestInit }[] = [];
	const net = { offline: false };
	const fetch = async (input: string, init?: RequestInit) => {
		calls.push({ url: input, init });
		if (net.offline) throw new TypeError("Failed to fetch");
		const pathname = new URL(input, ORIGIN).pathname;
		return routes[pathname] ? routes[pathname]() : new Response("", { status: 404 });
	};
	const worker = createWorker(release, {
		caches: caches as unknown as CacheStorage,
		cacheKeys: () => caches.keys(),
		fetch,
		timeoutMs: 25,
	});
	const later: Promise<unknown>[] = [];
	const respond = (kind: "fresh" | "immutable" | "static", req: WorkerRequest) =>
		worker.respond(kind, req, (work) => later.push(work));
	return { worker, caches, calls, net, later, respond };
}

const current = (caches: MemoryCaches) => caches.stores.get(cacheName("2"))!;

const request = (path: string, overrides: Partial<WorkerRequest> = {}): WorkerRequest => ({
	url: new URL(path, ORIGIN).href,
	method: "GET",
	mode: "cors",
	cache: "default",
	headers: { has: () => false },
	...overrides,
});

describe("Slovko service worker cache", () => {
	it("файли версії та краулінгу ідуть повз кеш, сторінки — fresh, збірка — immutable, статика — static", () => {
		const { worker } = setup();
		expect(worker.kindOf(request(`${BASE}/`), ORIGIN)).toBe("fresh");
		expect(worker.kindOf(request(`${BASE}/unknown/`, { mode: "navigate" }), ORIGIN)).toBe("fresh");
		expect(worker.kindOf(request(`${BASE}/_app/env.js`), ORIGIN)).toBe("fresh");
		expect(worker.kindOf(request(`${BASE}/_app/immutable/entry/start.A.js`), ORIGIN)).toBe("immutable");
		expect(worker.kindOf(request(`${BASE}/images/background/bg-dark-v01.webp`), ORIGIN)).toBe("static");
		expect(worker.kindOf(request(`${BASE}/app-version.json`), ORIGIN)).toBe("pass");
		expect(worker.kindOf(request(`${BASE}/_app/version.json`), ORIGIN)).toBe("pass");
		expect(worker.kindOf(request("/MindStep/"), ORIGIN)).toBe("pass");
	});

	it("сторінки йдуть мережею спершу з no-cache та оновлюють кеш", async () => {
		const { respond, caches, calls } = setup({ [`${BASE}/`]: () => new Response("нова") });
		await (await caches.open(cacheName("2"))).put(`${BASE}/`, new Response("стара"));
		const response = await respond("fresh", request(`${BASE}/`));
		expect(await response.text()).toBe("нова");
		expect(calls[0].init?.cache).toBe("no-cache");
		expect(await (await current(caches).match(`${BASE}/`))?.text()).toBe("нова");
	});

	it("офлайн-навігація без копії сторінки перенаправляє на корінь /Slovko/", async () => {
		const { respond, caches, net } = setup();
		await (await caches.open(cacheName("2"))).put(`${BASE}/`, new Response("home"));
		net.offline = true;
		const res = await respond("fresh", request(`${BASE}/missing/`, { mode: "navigate" }));
		expect([res.status, res.headers.get("location")]).toEqual([302, `${ORIGIN}${BASE}/`]);
	});

	it("статика повертається з кешу одразу і оновлюється у фоні", async () => {
		const path = `${BASE}/icon-192.png`;
		const { respond, caches, later } = setup({ [path]: () => new Response("new-icon") });
		await (await caches.open(cacheName("2"))).put(path, new Response("old-icon"));
		expect(await (await respond("static", request(path))).text()).toBe("old-icon");
		await Promise.all(later);
		expect(await (await current(caches).match(path))?.text()).toBe("new-icon");
	});

	it("install переносить незмінені файли (carryOver), прекешує і переживає збій одного файлу", async () => {
		const { worker, caches, calls } = setup({
			[`${BASE}/`]: () => new Response("<html></html>"),
			[`${BASE}/manifest.json`]: () => new Response("{}"),
			[`${BASE}/_app/immutable/assets/0.B.css`]: () => new Response("", { status: 500 }),
			[`${BASE}/icon-192.png`]: () => new Response("icon"),
			[`${BASE}/images/background/bg-dark-v01.webp`]: () => new Response("bg"),
		});
		const old = await caches.open(cacheName("1"));
		await old.put(`${BASE}/_app/immutable/entry/start.A.js`, new Response("carried"));
		await old.put(`${BASE}/app-version.json`, new Response("stale-version"));

		await worker.install();

		expect(calls.some((c) => c.url.endsWith("start.A.js"))).toBe(false);
		expect(calls.some((c) => c.url.endsWith("app-version.json"))).toBe(false);
		const cur = current(caches);
		expect(await (await cur.match(`${BASE}/_app/immutable/entry/start.A.js`))?.text()).toBe("carried");
		expect(await cur.match(`${BASE}/app-version.json`)).toBeUndefined();
		expect(await cur.match(`${BASE}/`)).toBeDefined();
		expect(await cur.match(`${BASE}/_app/immutable/assets/0.B.css`)).toBeUndefined();
	});

	it("activate видаляє лише кеші середовища поточної збірки", async () => {
		const { worker, caches } = setup();
		await caches.open(`${CACHE_PREFIX}1`);
		await caches.open(`${CACHE_PREFIX}2`);
		await caches.open("vetcrewgames_sw_1");

		await worker.activate();

		expect(await caches.has(`${CACHE_PREFIX}1`)).toBe(false);
		expect(await caches.has(`${CACHE_PREFIX}2`)).toBe(true);
		expect(await caches.has("vetcrewgames_sw_1")).toBe(true);
	});

	it("cache prefixes for prod and dev do not overlap", () => {
		const production = getCachePrefix("prod");
		const development = getCachePrefix("dev");

		expect(production).toBe("slovko-prod-cache-");
		expect(development).toBe("slovko-dev-cache-");
		expect(development.startsWith(production)).toBe(false);
		expect(CACHE_PREFIX).toMatch(/^slovko-(prod|dev)-cache-$/);
	});

	it("production worker does not claim the nested development base path", () => {
		expect(isWithinAppScope("/Slovko/", "/Slovko/", "prod")).toBe(true);
		expect(isWithinAppScope("/Slovko/round/", "/Slovko/", "prod")).toBe(true);
		expect(isWithinAppScope("/Slovko/dev", "/Slovko/", "prod")).toBe(false);
		expect(isWithinAppScope("/Slovko/dev/game/", "/Slovko/", "prod")).toBe(
			false,
		);
		expect(isWithinAppScope("/Slovko/dev/", "/Slovko/dev/", "dev")).toBe(true);
		expect(isWithinAppScope("/MindStep/", "/Slovko/", "prod")).toBe(false);
	});
});
