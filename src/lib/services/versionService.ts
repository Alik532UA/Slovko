import { versionStore } from "../controllers/VersionStore.svelte";
import { asset } from "$app/paths";
import { logService } from "./logService.svelte";
import { ownCacheNames, unregisterOwnServiceWorkers } from "./ownScope";
import { localStorageProvider } from "./storage/storageProvider";

const VERSION_URL = asset("app-version.json");
const CACHE_VERSION_KEY = "app_cache_version";
const REFUSED_VERSION_KEY = "app_update_refused_version";
const REFUSED_AT_KEY = "app_update_refused_at";
const ATTEMPTED_VERSION_KEY = "app_update_attempted_version";

const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

/**
 * Мінімум між перевірками. Повернення до вкладки піднімає і `visibilitychange`,
 * і `focus`, тож без цього одне переключення вікна дає два запити поспіль.
 */
const MIN_CHECK_INTERVAL_MS = 60 * 1000;
let lastCheckAt = 0;

/**
 * Скільки чекати на `app-version.json`. Файл важить кілька десятків байтів і
 * лежить на тому самому хості, тож десять секунд — це вже точно не «повільно»,
 * а «не відповість». Менше брати не варто: у поїзді чи метро повільна, але
 * жива мережа не мусить читатися як обрив.
 */
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Порівнює дві версії (v1 < v2 ?)
 * Повертає true, якщо v1 менша за v2
 */
function isVersionOlder(v1: string, v2: string): boolean {
	const p1 = v1.split(".").map(Number);
	const p2 = v2.split(".").map(Number);

	for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
		const part1 = p1[i] || 0;
		const part2 = p2[i] || 0;
		if (part1 < part2) return true;
		if (part1 > part2) return false;
	}
	return false;
}

/**
 * Сервіс для перевірки оновлень
 */
export async function checkForUpdates() {
	if (typeof navigator !== "undefined" && navigator.onLine === false) {
		logService.log("version", "Offline — update check skipped.");
		return;
	}

	const now = Date.now();
	if (now - lastCheckAt < MIN_CHECK_INTERVAL_MS) {
		logService.log(
			"version",
			"Update check skipped: checked less than a minute ago.",
		);
		return;
	}
	lastCheckAt = now;

	logService.log("version", "Checking for updates...");

	let response: Response;
	try {
		// Примусово обходимо будь-яке кешування (SW, CDN, Browser)
		response = await fetch(`${VERSION_URL}?t=${now}`, {
			cache: "no-store",
			/*
			 * Межа часу, бо «немає мережі» й «мережа є, відповіді немає» — різні
			 * випадки, і другий сам не закінчується.
			 *
			 * `navigator.onLine` вище ловить лише перший. Другий — це captive
			 * portal у готелі чи кафе, мертвий проксі, вимкнений посеред запиту
			 * тунель: з'єднання встановлюється, і `fetch` висить, доки браузер не
			 * здасться сам (у Chrome це десятки секунд, а в частині випадків не
			 * настає ніколи). Перевірка викликається з `visibilitychange` і
			 * `focus`, тобто щоразу, коли до вкладки повертаються, — тож висів би
			 * не один запит, а по одному на кожне повернення.
			 *
			 * Видимих наслідків це не давало (банер оновлення просто не
			 * з'являвся), і саме тому могло жити довго. Відмова за часом
			 * потрапляє в той самий `catch` нижче, що й будь-який мережевий збій,
			 * і так само не інкрементує лічильник помилок.
			 */
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
			headers: {
				"Cache-Control": "no-cache, no-store, must-revalidate",
				Pragma: "no-cache",
				Expires: "0",
			},
		});
	} catch (error) {
		// Мережевий збій — очікувана ситуація, а не поломка застосунку: зникла
		// мережа, вкладка лишилась відкритою після зупинки dev-сервера, впав
		// хостинг. logService.error() інкрементує errorCount, від якого
		// засвічується бейдж помилок, тому такі випадки туди потрапляти не мають —
		// інакше вони ховають справжні помилки.
		logService.warn(
			"version",
			"Update check skipped: version file unreachable.",
			error,
		);
		return;
	}

	try {
		if (!response.ok) {
			logService.error(
				"version",
				`Failed to fetch version info: ${response.status}`,
			);
			return;
		}

		const data = await response.json();
		const serverVersion = data.version;
		const minVersion = data.minVersion || "0.0.0";

		// Поточна версія, яка ЗАРАЗ запущена в браузері (Build-time)
		const runningVersion = versionStore.currentVersion;

		const refusedVersion = localStorageProvider.getItem(REFUSED_VERSION_KEY);
		const refusedAt = parseInt(
			localStorageProvider.getItem(REFUSED_AT_KEY) || "0",
		);

		logService.log("version", "Version comparison:", {
			server: serverVersion,
			minRequired: minVersion,
			running: runningVersion,
			refused: refusedVersion,
		});

		if (refusedVersion) {
			versionStore.setRefusal(refusedVersion, refusedAt);
		}

		// ПЕРЕВІРКА НА КРИТИЧНУ ВЕРСІЮ
		// Якщо поточно запущена версія менша за критичну — оновлюємо миттєво
		const isCritical =
			runningVersion === minVersion ||
			isVersionOlder(runningVersion, minVersion);
		if (
			isCritical &&
			runningVersion !== "0.0.0" &&
			runningVersion !== serverVersion
		) {
			logService.warn("version", "CRITICAL UPDATE REQUIRED. Forcing reload...");
			await applyUpdate();
			return;
		}

		// Синхронізуємо маркер версії у storage із запущеною (build-time) версією
		const cachedVersion = localStorageProvider.getItem(CACHE_VERSION_KEY);
		if (cachedVersion !== runningVersion) {
			logService.log(
				"version",
				`Version changed from ${cachedVersion} to ${runningVersion}. Updating cache marker.`,
			);
			localStorageProvider.setItem(CACHE_VERSION_KEY, runningVersion);
			// Оновлення фактично пройшло, стираємо маркер спроби
			localStorageProvider.removeItem(ATTEMPTED_VERSION_KEY);
		}

		versionStore.setServerVersion(serverVersion); // Зберігаємо для відображення в UI

		// Якщо на сервері версія новіша за ту, що запущена
		if (
			runningVersion !== serverVersion &&
			isVersionOlder(runningVersion, serverVersion)
		) {
			const now = Date.now();
			const isNewerThanRefused = serverVersion !== refusedVersion;
			const isCooldownOver = now - refusedAt > FIVE_DAYS_MS;

			// Якщо ми щойно спробували оновитися до цієї (або новішої) версії, але після релоаду все ще маємо стару
			const attemptedVersion = localStorageProvider.getItem(
				ATTEMPTED_VERSION_KEY,
			);
			const isAlreadyAttempted =
				attemptedVersion === serverVersion || attemptedVersion === "latest";

			logService.log("version", "Conditions for showing update banner:", {
				isNewerThanRefused,
				isCooldownOver,
				isAlreadyAttempted,
			});

			if (isAlreadyAttempted) {
				logService.warn(
					"version",
					"Action: Update proposal suppressed. Already attempted but app version hasn't changed. Likely cached/dev mode issue.",
				);
			} else if (!refusedVersion || isNewerThanRefused || isCooldownOver) {
				logService.log("version", "Action: Triggering update proposal banner.");
				versionStore.setUpdate(true);
			} else {
				logService.log(
					"version",
					"Action: Update proposal suppressed (cooldown/refused).",
				);
			}
		} else {
			logService.log("version", "App is already running the latest version.");
		}
	} catch (error) {
		logService.error("version", "Error during update check:", error);
	}
}

/**
 * Виконує оновлення (застосовує нову версію)
 */
export async function applyUpdate(
	targetVersion?: string,
	onProgress?: (step: "sw" | "cache") => void,
) {
	logService.log(
		"version",
		`applyUpdate called with target ${targetVersion}. Starting update process...`,
	);

	try {
		logService.log("version", "Clearing caches and unregistering SW...");
		await clearCaches(onProgress);

		localStorageProvider.removeItem(REFUSED_VERSION_KEY);
		localStorageProvider.removeItem(REFUSED_AT_KEY);

		// Записуємо версію, яку намагалися завантажити, щоб уникнути безкінечного циклу оновлень
		localStorageProvider.setItem(
			ATTEMPTED_VERSION_KEY,
			targetVersion || "latest",
		);

		logService.log("version", "Performing HARD reload with cache buster...");

		// Створюємо URL з параметром для обходу HTTP-кешу браузера
		const url = new URL(window.location.href);
		url.searchParams.set("upd", Date.now().toString());

		// Використовуємо href для гарантованого релоаду
		window.location.href = url.toString();
	} catch (e) {
		logService.error("version", "Failed to perform clean update:", e);
		// Fallback до звичайного релоаду
		window.location.reload();
	}
}

/**
 * Пропускає оновлення, запам'ятовує версію та час відмови
 */
export function skipUpdate() {
	logService.log("version", "skipUpdate called. Postponing update...");
	if (versionStore.currentVersion) {
		const now = Date.now();
		logService.log(
			"version",
			`Postponing version ${versionStore.currentVersion} until ${new Date(now + FIVE_DAYS_MS).toISOString()}`,
		);

		localStorageProvider.setItem(
			REFUSED_VERSION_KEY,
			versionStore.currentVersion,
		);
		localStorageProvider.setItem(REFUSED_AT_KEY, now.toString());

		versionStore.setRefusal(versionStore.currentVersion, now);
		versionStore.setUpdate(false);
	} else {
		logService.warn(
			"version",
			"skipUpdate called but currentVersion is missing in store.",
		);
	}
}

/**
 * Прибрати воркер і кеші ПЕРЕД перезавантаженням у нову версію.
 *
 * ЛИШЕ СВОЇ — за `scope` реєстрації й за ознаками імені кеша (`ownScope.ts`).
 *
 * Доти цикл по реєстраціях не мав фільтра ВЗАГАЛІ, і ціна цього виявилася не в
 * Slovko: `getRegistrations()` віддає реєстрації всього origin, а на
 * `alik532ua.github.io` це кожен проєкт акаунта. Тобто будь-яке застосування
 * оновлення тут — включно з примусовим за `minVersion`, яке людина не
 * натискає, — знімало service worker у `MindStep`, `AudioRemote` і решти.
 * Симптом у сусіда: сайт раптово перестав працювати офлайн, і шукати причину
 * довелося б у чужому репозиторії.
 *
 * Кеші поруч фільтрувалися від початку — і саме тому дефект був невидимий:
 * рядок «Cache Storage cleared (Slovko only)» у журналі стосувався кешів і
 * читався як твердження про весь крок.
 */
async function clearCaches(onProgress?: (step: "sw" | "cache") => void) {
	// 1. Очищення Service Workers (важливо дочекатися завершення)
	try {
		const removed = await unregisterOwnServiceWorkers();
		logService.log("version", `Own service workers unregistered: ${removed}.`);
	} catch (e) {
		logService.error("version", "SW unregistration failed:", e);
	}

	onProgress?.("sw");

	// 2. Очищення Cache API
	if ("caches" in window) {
		try {
			const keys = await caches.keys();
			// Видаляємо лише кеші проєкту Slovko
			await Promise.all(ownCacheNames(keys).map((key) => caches.delete(key)));
			logService.log("version", "Cache Storage cleared (Slovko only).");
		} catch (e) {
			logService.error("version", "Cache deletion failed:", e);
		}
	}

	onProgress?.("cache");
}
