/// <reference types="@sveltejs/kit" />
import { assets, immutable, prerendered } from "$app/manifest";
import { version } from "$app/env";
import { resolve } from "$app/paths";
import { createWorker, isWithinAppScope } from "#lib/pwa/cache.ts";
import { STORAGE_ENV } from "#lib/services/storagePrefix.ts";

/**
 * SERVICE WORKER SLOVKO — обгортка подій браузера над `lib/pwa/cache.ts`.
 *
 * Стратегії й межі:
 *   • Поза власним origin і межею `SCOPE` (`isOwnUrl`) — не перехоплюється.
 *   • Оновлення застосовує користувач через `UpdateNotification` + `applyUpdate()`
 *     (без `skipWaiting()` / `clients.claim()`), щоб жива вкладка не втратила чанки.
 *   • HTML та навігація йдуть мережею спершу (`no-cache`) з fallback у кеш.
 */
const SCOPE = resolve("/");
const BASE = SCOPE.replace(/\/$/, "");
const build = immutable.map((f) => `${BASE}/${f.path}`);
const files = assets.map((f) => `${BASE}/${f.path}`);
const prerenderedPaths = prerendered.map((f) => `${BASE}/${f.path}`);

function isOwnUrl(url) {
	return (
		url.origin === self.location.origin &&
		isWithinAppScope(url.pathname, SCOPE, STORAGE_ENV)
	);
}

const worker = createWorker(
	{ base: BASE, version, build, files, prerendered: prerenderedPaths },
	{
		caches,
		cacheKeys: () => caches.keys(),
		fetch: (input, init) => fetch(input, init),
	},
);

self.addEventListener("install", (event) => {
	event.waitUntil(worker.install());
});

self.addEventListener("activate", (event) => {
	event.waitUntil(worker.activate());
});

self.addEventListener("fetch", (event) => {
	const url = new URL(event.request.url);
	if (!isOwnUrl(url)) return;

	const kind = worker.kindOf(event.request, self.location.origin);
	if (kind === "pass") return;

	event.respondWith(
		worker.respond(kind, event.request, (work) => event.waitUntil(work)),
	);
});
