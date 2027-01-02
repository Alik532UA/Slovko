import adapter from "@sveltejs/adapter-static";
import { sveltekit } from "@sveltejs/kit/vite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const pkg = JSON.parse(readFileSync("./package.json", "utf-8")) as {
	version: string;
};

/**
 * SvelteKit чекає літеральний тип (`"" | `/${string}``), а не широкий `string`.
 * Приведення тут не косметика: до 2026-08-23 цей файл НЕ перевірявся типами
 * узагалі (`svelte-check` дивиться на `src/`, а конфіг імпортували лише
 * `scripts/` та `e2e/`). Щойно його зажадав інваріант із `src/`
 * (`csp-hash.test.ts`), виявилося шість латентних невідповідностей — усі
 * саме такого роду.
 */
const basePath = (process.env.BASE_PATH ?? "/Slovko") as "" | `/${string}`;
const usesEmulator = process.env.VITE_USE_FIREBASE_EMULATOR === "true";

/**
 * Хеші інлайн-скриптів `app.html` обчислюються зі збірки, а не вписуються
 * руками: вписаний хеш розходиться з файлом при першому ж редагуванні, і
 * скрипт після цього блокується МОВЧКИ — сторінка малюється, просто щось
 * перестає працювати.
 *
 * Тут їх три, і всі мусять виконатися до гідратації:
 *   1. бутстрап теми — інакше блимає світлим на темній темі;
 *   2. діагностика падінь — вона ловить помилки, через які застосунок так і не
 *      відрендериться, тож пізніше її ставити нема сенсу;
 *   3. подія «можна встановити» (`beforeinstallprompt`) — вона приходить один
 *      раз і рано, тож слухач у модулі бандла міг би її пропустити.
 *
 * `mode: 'auto'` дає nonce у dev і хеші у пререндері. `unsafe-inline` тут НЕ
 * вживається навмисно: за наявності хешів браузер його ігнорує (CSP Level 2),
 * тож він створював би оманливе відчуття запасного варіанта.
 */
function inlineScriptHashes(): `sha256-${string}`[] {
	const html = readFileSync("src/app.html", "utf8");
	const open = "<script>";
	const close = "</" + "script>";

	const hashes: `sha256-${string}`[] = [];
	let from = 0;
	for (;;) {
		const start = html.indexOf(open, from);
		if (start < 0) break;
		const end = html.indexOf(close, start);
		if (end < 0) break;
		// CRLF → LF перед хешуванням: браузер хешує текстовий вузол ПІСЛЯ розбору
		// HTML, а розбір нормалізує переноси («preprocessing the input stream»).
		// Тут `app.html` наразі з LF, тож рядок нічого не змінює — але без нього
		// правильність трималася б на випадковості: один свіжий клон на Windows, і
		// в політику поїде хеш, якого браузер не приймає, а заблокований скрипт
		// першого кадру нічого видимого не ламає. Заміряно 2026-08-23 у
		// `teatralo4ka` (зникла заставка) і `DigitalWorkshop` (мигала тема).
		const body = html.slice(start + open.length, end).replace(/\r\n/g, "\n");
		hashes.push(`sha256-${createHash("sha256").update(body).digest("base64")}`);
		from = end + close.length;
	}

	if (hashes.length !== 3) {
		throw new Error(
			`app.html: очікувалось 3 інлайн-скрипти (тема + діагностика + подія встановлення), знайдено ${hashes.length}. ` +
				"CSP заблокувала б їх мовчки — онови цей перелік разом із app.html.",
		);
	}
	return hashes;
}

export const kitCsp = {
	mode: "auto",
	directives: {
		"default-src": ["self"],
		"script-src": [
			"self",
			...inlineScriptHashes(),
			"https://www.googletagmanager.com",
			"https://apis.google.com",
			// reCAPTCHA, яку Firebase Auth підтягує сам у рантаймі: у бандлі
			// цих адрес немає, вони з'являються лише в консолі браузера.
			"https://www.google.com",
			"https://www.gstatic.com",
		],
		"connect-src": [
			"self",
			...(usesEmulator
				? ([
						"http://localhost:*",
						"ws://localhost:*",
						"http://127.0.0.1:*",
						"ws://127.0.0.1:*",
					] as const)
				: ([] as const)),
			// Firestore і решта Google API.
			"https://*.googleapis.com",
			// Realtime Database — і https, і сокет: SDK тримає постійне
			// з'єднання, тож без wss синхронізація тихо не працює.
			"https://*.firebaseio.com",
			"https://*.firebasedatabase.app",
			"wss://*.firebasedatabase.app",
			// Оновлення токена сесії.
			"https://securetoken.google.com",
			"https://*.google-analytics.com",
			"https://*.analytics.google.com",
			// reCAPTCHA не лише завантажується, а й шле власні запити.
			"https://www.google.com",
			// Клієнт Google API шле телеметрію на /js/gen_204.
			"https://apis.google.com",
		],
		"img-src": ["self", "data:", "blob:", "https:"],
		"style-src": ["self", "unsafe-inline"],
		"font-src": ["self", "data:"],
		// Вхід через Google відкривається в iframe, який ставить Firebase Auth.
		"frame-src": [
			"self",
			"https://*.firebaseapp.com",
			"https://accounts.google.com",
			"https://www.google.com",
		],
		// Firebase App Check створює Worker із blob-адреси. Задається явно, а
		// не через фолбек на `script-src`: у dev політика приходить заголовком
		// із nonce, у пререндері — мета-тегом без нього, і поведінка фолбеку
		// в цих двох випадках різна.
		"worker-src": ["self", "blob:"],
		"object-src": ["none"],
		"base-uri": ["self"],
		"form-action": ["self"],
	},
} satisfies NonNullable<Parameters<typeof sveltekit>[0]>["csp"];

export default defineConfig({
	plugins: [
		sveltekit({
			adapter: adapter({
				pages: "build",
				assets: "build",
				fallback: "404.html",
				precompress: false,
				strict: true,
			}),
			/**
			 * Домени взято зі стека проєкту, а не зі здогадок: Firebase Auth,
			 * Firestore, Realtime Database і Google Analytics. Забути `connect-src`
			 * означає, що запити блокуються мовчки, а код виглядає робочим.
			 *
			 * Орієнтир — конфіг `teatralo4ka.odesa.ua`, зібраний із реального
			 * відлагодження в консолі браузера на тому самому наборі сервісів.
			 */
			csp: kitCsp,
			paths: {
				base: basePath,
			},
			serviceWorker: {
				register: false,
			},
			prerender: {
				handleHttpError: ({ path, message }) => {
					if (path.endsWith("manifest.json")) {
						return;
					}

					throw new Error(message);
				},
			},
		}),
	],
	define: {
		__APP_VERSION__: JSON.stringify(pkg.version),
		__BUILD_TIME__: JSON.stringify(new Date().toISOString()),
	},
});
