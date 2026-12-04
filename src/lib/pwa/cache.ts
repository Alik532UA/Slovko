/**
 * ОФЛАЙН І ОНОВЛЕННЯ SLOVKO — чиста логіка service worker, винесена з
 * `src/service-worker.js` для юніт-перевірки без браузера (`caches`, `fetch`).
 *
 * HTML і пререндерені сторінки — МЕРЕЖЕЮ Спершу з `no-cache` (та fallback на
 * кеш по таймауту / офлайн), щоб встановлений застосунок бачив нову версію
 * першим же відкриттям, не застрягаючи в кешованому HTML.
 *
 * Файли збірки (`_app/immutable/…`) — з кешу спершу (`carryOver` переносить
 * незмінені між версіями), статика (`static/`) — Stale-While-Revalidate.
 * Файли версії та краулінгу не кешуються ніколи (`NEVER_CACHED`).
 */
import {
	STORAGE_ENV,
	type StorageEnvironment,
} from "../services/storagePrefix";

export function getCachePrefix(env: StorageEnvironment): string {
	return `slovko-${env}-cache-`;
}

export const CACHE_PREFIX = getCachePrefix(STORAGE_ENV);

export const cacheName = (version: string) => `${CACHE_PREFIX}${version}`;

export function isWithinAppScope(
	pathname: string,
	scope: string,
	env: StorageEnvironment,
): boolean {
	if (!pathname.startsWith(scope)) return false;
	if (env === "dev") return true;

	const nestedDevelopmentPath = `${scope}dev`;
	return (
		pathname !== nestedDevelopmentPath &&
		!pathname.startsWith(`${nestedDevelopmentPath}/`)
	);
}

/** Службові файли, які мають іти повз кеш напряму на сервер. */
const NEVER_CACHED = [
	"/_app/version.json",
	"/app-version.json",
	"/robots.txt",
	"/llms.txt",
	"/sitemap.xml",
];

export interface Release {
	base: string;
	version: string;
	build: readonly string[];
	files: readonly string[];
	prerendered: readonly string[];
}

export interface WorkerEnv {
	caches: CacheStorage;
	cacheKeys: () => Promise<string[]>;
	fetch: (input: string, init?: RequestInit) => Promise<Response>;
	timeoutMs?: number;
	fetchTimeoutMs?: number;
}

export type WorkerRequest = Pick<
	Request,
	"url" | "method" | "mode" | "cache"
> & {
	headers: Pick<Headers, "has">;
};

export type Kind = "fresh" | "immutable" | "static" | "pass";

export type Later = (work: Promise<unknown>) => void;

export function createWorker(release: Release, env: WorkerEnv) {
	const root = release.base.replace(/\/$/, "");
	const scope = `${root}/`;
	const name = cacheName(release.version);
	const build = new Set(release.build);
	const files = new Set(release.files);
	const prerendered = new Set(release.prerendered);

	const netFetch = (url: string, init: RequestInit = {}) =>
		env.fetch(url, {
			...init,
			signal: AbortSignal.timeout(env.fetchTimeoutMs ?? 15_000),
		});

	function kindOf(request: WorkerRequest, origin: string): Kind {
		if (request.method !== "GET" || request.headers.has("range")) {
			return "pass";
		}
		const url = new URL(request.url);
		if (url.origin !== origin || !url.pathname.startsWith(scope)) {
			return "pass";
		}
		const relPath = url.pathname.slice(root.length);
		if (NEVER_CACHED.includes(relPath)) return "pass";
		if (relPath.startsWith("/_app/immutable/")) return "immutable";
		if (
			request.mode === "navigate" ||
			relPath === "/" ||
			relPath === "/_app/env.js" ||
			prerendered.has(url.pathname)
		) {
			return "fresh";
		}
		return files.has(url.pathname) ? "static" : "pass";
	}

	async function store(
		cache: Cache,
		url: string,
		response: Response,
	): Promise<Response> {
		if (
			response.ok &&
			!response.redirected &&
			(response.type === "basic" || response.type === "default")
		) {
			await cache.put(url, response.clone());
		}
		return response;
	}

	async function offlineFallback(
		request: WorkerRequest,
		cache: Cache,
	): Promise<Response> {
		const url = new URL(request.url);
		if (
			request.mode === "navigate" &&
			url.pathname !== scope &&
			(await cache.match(scope))
		) {
			return Response.redirect(new URL(scope, url).href, 302);
		}
		return Response.error();
	}

	async function fresh(
		cache: Cache,
		request: WorkerRequest,
		later: Later,
	): Promise<Response> {
		const mode =
			request.cache === "reload" || request.cache === "no-store"
				? request.cache
				: "no-cache";
		const network = netFetch(request.url, {
			cache: mode,
			credentials: "same-origin",
			redirect: request.mode === "navigate" ? "manual" : "follow",
		}).then((response) => store(cache, request.url, response));
		const cached = await cache.match(request.url, { ignoreSearch: true });
		if (!cached) {
			return network.catch(() => offlineFallback(request, cache));
		}
		const settled = network.catch(() => cached);
		later(settled);
		const timeout = new Promise<Response>((resolve) =>
			setTimeout(() => resolve(cached), env.timeoutMs ?? 4_000),
		);
		return Promise.race([settled, timeout]);
	}

	async function respond(
		kind: Exclude<Kind, "pass">,
		request: WorkerRequest,
		later: Later,
	): Promise<Response> {
		const cache = await env.caches.open(name);
		if (kind === "fresh") return fresh(cache, request, later);
		const cached = await cache.match(request.url);
		const network = () =>
			netFetch(request.url, { credentials: "same-origin" }).then((r) =>
				store(cache, request.url, r),
			);
		if (!cached) return network();
		if (kind === "static") later(network().catch(() => undefined));
		return cached;
	}

	async function carryOver(cache: Cache): Promise<void> {
		for (const key of await env.cacheKeys()) {
			if (!key.startsWith(CACHE_PREFIX) || key === name) continue;
			const old = await env.caches.open(key);
			for (const req of await old.keys()) {
				const path = new URL(req.url).pathname;
				if (!build.has(path) && !files.has(path)) continue;
				if (NEVER_CACHED.includes(path.slice(root.length))) continue;
				const match = await old.match(req);
				if (match) await cache.put(req.url, match);
			}
		}
	}

	async function install(): Promise<void> {
		const cache = await env.caches.open(name);
		await carryOver(cache);

		const precachePages = new Set([scope, ...release.prerendered]);
		const precacheAssets = new Set(
			[...release.build, ...release.files].filter(
				(path) => !NEVER_CACHED.includes(path.slice(root.length)),
			),
		);

		const cachePage = async (path: string) => {
			const response = await netFetch(path, {
				cache: "no-cache",
				credentials: "same-origin",
			});
			await store(cache, path, response);
		};

		const cacheAsset = async (path: string) => {
			if (await cache.match(path)) return;
			const response = await netFetch(path, {
				credentials: "same-origin",
			});
			await store(cache, path, response);
		};

		await Promise.allSettled([
			...[...precachePages].map(cachePage),
			...[...precacheAssets].map(cacheAsset),
		]);
	}

	async function activate(): Promise<void> {
		for (const key of await env.cacheKeys()) {
			if (key.startsWith(CACHE_PREFIX) && key !== name) {
				await env.caches.delete(key);
			}
		}
	}

	return { kindOf, respond, install, activate };
}
