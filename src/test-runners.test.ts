// @vitest-environment node
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Кожен файл перевірки належить раннеру, який у проєкті справді є
 * (AI-AGENT-PITFALLS-v8 § 1.3).
 *
 * Клас дефекту: файл виглядає як перевірка, рахується в переліку «що в нас
 * тестується» — і не запускається ніде. Три способи, якими це стається:
 *
 *   1. Раннера немає в залежностях узагалі (файл під Playwright у проєкті,
 *      де Playwright не встановлений).
 *   2. Раннер є, конфігу немає.
 *   3. Раннер і конфіг є, але файл лежить поза `testDir` — Playwright його
 *      просто не бачить, і жодного слова про це не буде.
 *
 * Мовчазне зникнення перевірки гірше за порожню заглушку: заглушка хоч
 * виконується. Окремо ловиться `@ts-nocheck` — він вимикає останній гейт,
 * який міг би помітити мертвий імпорт.
 *
 * Зворотний експеримент (§ 1.1): тимчасово прибрати `vitest` із
 * `devDependencies` — перевірка має перелічити всі файли перевірок проєкту.
 */

/** Корінь проєкту: vitest завжди стартує звідти, на відміну від `__dirname` в ESM. */
const ROOT = process.cwd().replace(/\\/g, "/");

/** Каталоги, у яких взагалі можуть лежати файли перевірок. */
const SEARCH_DIRS = ["src", "tests", "e2e"];

const RUNNERS = [
	{
		imports: "@playwright/test",
		dep: "@playwright/test",
		config: /^playwright\.config\./,
	},
	{
		imports: "vitest",
		dep: "vitest",
		config: /^vitest\.config\.|^vite\.config\./,
	},
];

function playwrightTestDir(): string | null {
	const config = readdirSync(ROOT).find((f) => /^playwright\.config\./.test(f));
	if (!config) return null;
	const source = readFileSync(join(ROOT, config), "utf8");
	const match = source.match(/testDir\s*:\s*['"`]\.?\/?([^'"`]+)['"`]/);
	return match ? match[1].replace(/\/$/, "") : null;
}

/**
 * Коментарі відрізаються перед пошуком імпорту, інакше перевірка оголосить
 * сиротою сама себе: у докблоці вище процитовано назви раннерів.
 */
function withoutComments(source: string): string {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

function walk(dir: string, out: string[] = []): string[] {
	if (!existsSync(dir)) return out;
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) walk(full, out);
		else if (/\.(spec|test)\.(ts|js)$/.test(entry))
			out.push(full.replace(/\\/g, "/"));
	}
	return out;
}

/** Усі джерела, а не лише файли перевірок: керуючий символ шкідливий будь-де. */
function walkSources(dir: string, out: string[] = []): string[] {
	if (!existsSync(dir)) return out;
	for (const entry of readdirSync(dir)) {
		const full = join(dir, entry);
		if (statSync(full).isDirectory()) walkSources(full, out);
		else if (/\.(ts|js|svelte|css|json|html)$/.test(entry))
			out.push(full.replace(/\\/g, "/"));
	}
	return out;
}

const specFiles = SEARCH_DIRS.flatMap((dir) => walk(join(ROOT, dir))).map((f) =>
	f.slice(ROOT.length + 1),
);

const importsRunner = (source: string, runner: { imports: string }) =>
	new RegExp(
		`from\\s*['"]${runner.imports.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&")}['"]`,
	).test(source);

/**
 * Раннер файлу — за його імпортами, ЗА ПОСИЛАННЯМИ на локальні модулі.
 *
 * Пряме порівняння рядка тут більше не годиться, і це не послаблення, а
 * виправлення. Специфікації Playwright беруть `test` не з `@playwright/test`,
 * а з власного модуля фікстур (ANALYTICS-v9 § 5.2, `AN-E2E-BLOCK`): глушилка
 * аналітики мусить діяти на КОЖНУ сторінку, а не лише там, де її згадали.
 * Після того переходу пряме порівняння оголосило б сиротами всі специфікації
 * одразу — тобто гейт червонів би на цілком правильному коді, а справжню
 * сироту в тій купі вже ніхто б не побачив.
 *
 * Гарантія лишається та сама: файл мусить ДОСЯГАТИ раннера. Обхід іде лише по
 * відносних шляхах і пам'ятає відвідане, тож цикл імпортів його не зациклює.
 */
function runnerOf(
	file: string,
	seen = new Set<string>(),
): (typeof RUNNERS)[number] | undefined {
	const abs = join(ROOT, file);
	if (seen.has(abs) || !existsSync(abs) || statSync(abs).isDirectory())
		return undefined;
	seen.add(abs);

	const source = withoutComments(readFileSync(abs, "utf8"));
	const direct = RUNNERS.find((r) => importsRunner(source, r));
	if (direct) return direct;

	for (const [, spec] of source.matchAll(/from\s*['"](\.[^'"]*)['"]/g)) {
		const base = join(file, "..", spec).replace(/\\/g, "/");
		// `./fixtures`, `./fixtures.ts` і `../lib/config/site.js` (TS-імпорт із розширенням JS).
		for (const candidate of [
			base,
			`${base}.ts`,
			`${base}.js`,
			base.replace(/\.js$/, ".ts"),
		]) {
			const found = runnerOf(candidate, seen);
			if (found) return found;
		}
	}
	return undefined;
}

describe("файли перевірок", () => {
	it("перевірка жива: файли перевірок узагалі знайдено", () => {
		expect(
			specFiles.length,
			"жодного файлу перевірки — сканер шукає не там",
		).toBeGreaterThan(2);
	});

	it("кожен файл перевірки належить раннеру, який у проєкті є", () => {
		const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
		const deps: Record<string, string> = {
			...pkg.dependencies,
			...pkg.devDependencies,
		};
		const rootEntries = readdirSync(ROOT);

		const orphans: string[] = [];
		for (const file of specFiles) {
			const runner = runnerOf(file);

			if (!runner) {
				orphans.push(
					`${file}: не досягає жодного раннера — ні прямо, ні через локальні імпорти`,
				);
				continue;
			}
			if (!deps[runner.dep]) {
				orphans.push(
					`${file}: імпортує ${runner.dep}, якого немає в package.json`,
				);
				continue;
			}
			if (!rootEntries.some((entry) => runner.config.test(entry))) {
				orphans.push(
					`${file}: імпортує ${runner.dep}, але конфігу для нього в корені немає`,
				);
				continue;
			}
			if (runner.dep === "@playwright/test") {
				const dir = playwrightTestDir();
				if (dir && !file.startsWith(`${dir}/`)) {
					orphans.push(
						`${file}: під Playwright, але поза testDir «${dir}» — раннер його не бачить`,
					);
				}
			}
		}

		expect(
			orphans,
			`перевірки, яких не запускає ніхто:\n${orphans.join("\n")}`,
		).toEqual([]);
	});

	it("суфікс файлів перевірок один на весь проєкт (PROJECT-STRUCTURE-v8 § 6)", () => {
		/*
		 * Обидва суфікси законні, але має бути обраний ОДИН. Розбіжність
		 * коштує не стилю: `test.include` у конфігу може ловити лише один із
		 * них, і тоді файл із «неправильним» суфіксом не запускається зовсім —
		 * а виглядає це як «тестів там немає».
		 *
		 * У цьому проєкті обрано `.test.ts`: так названі всі файли, крім
		 * одного — `wordShards.spec.ts` лежав самотнім винятком. Йому
		 * пощастило: `vitest.config.ts` ловить обидва. Наступному могло б і не.
		 *
		 * Розділення за призначенням (`.spec` — e2e, `.test` — юніт) тут не
		 * діє: під Playwright лежать `tests/e2e/*.spec.ts`, і саме тому
		 * порівнюються ЛИШЕ файли всередині `src/`.
		 */
		const inSrc = specFiles.filter((f) => f.startsWith("src/"));
		expect(inSrc.length).toBeGreaterThan(2);
		const wrongSuffix = inSrc.filter((f) => !/\.test\.(ts|js)$/.test(f));
		expect(
			wrongSuffix,
			`у src/ конвенція — .test.ts; ці файли з іншим суфіксом: ${wrongSuffix.join(", ")}`,
		).toEqual([]);
	});

	it("жоден файл перевірки не вимикає типи через @ts-nocheck", () => {
		const silenced = specFiles.filter((file) =>
			/^\s*\/\/\s*@ts-nocheck/m.test(readFileSync(join(ROOT, file), "utf8")),
		);
		expect(
			silenced,
			`@ts-nocheck вимикає останній гейт, який міг би помітити мертвий імпорт:\n${silenced.join("\n")}`,
		).toEqual([]);
	});

	/**
	 * Керуючий символ у джерелах — і регекс перестає збігатися будь-коли
	 * (AI-AGENT-PITFALLS-v8 § 1.1).
	 *
	 * Знайдено в цьому проєкті: у `cloud-database.test.ts` замість `\b` лежав
	 * БАЙТ U+0008 — так виглядає `\b`, який один раз пройшов через оболонку, що
	 * розгортає escape-послідовності. Регекс `/<0x08>push\(/` не може збігтися
	 * ніколи: символу 0x08 у джерелах не буває. Перевірка «push() у скриньці
	 * сигналів знімає стелю» була зелена ЗА ПОБУДОВОЮ — і зеленою лишилася б,
	 * якби `push()` там з'явився.
	 *
	 * Клас ширший за один файл, тож і перевірка ширша: жоден джерельний файл не
	 * містить керуючих символів C0, крім табуляції й переводу рядка. У тексті
	 * вони не потрібні нікому, а в регексі кожен із них — мовчазно мертва
	 * перевірка. `svelte-check` і ESLint цього не бачать: з погляду типів це
	 * коректний рядок, з погляду лінтера — коректний регекс.
	 *
	 * Зворотний експеримент виконано: 0x08 повернутий у той самий регекс разом
	 * зі впровадженим `push()` дав 21 passed; із правильним `\b` — падіння.
	 */
	it("у джерелах немає керуючих символів, від яких регекс тихо не збігається", () => {
		const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
		const sources = SEARCH_DIRS.flatMap((dir) => walkSources(join(ROOT, dir)));

		expect(
			sources.length,
			"джерел не знайдено — сканер шукає не там",
		).toBeGreaterThan(20);

		const bad: string[] = [];
		for (const file of sources) {
			const text = readFileSync(file, "utf8");
			text.split("\n").forEach((line, index) => {
				const at = line.search(CONTROL);
				if (at < 0) return;
				const code = line.charCodeAt(at).toString(16).padStart(4, "0");
				bad.push(
					`${file.slice(ROOT.length + 1)}:${index + 1} — U+${code.toUpperCase()}`,
				);
			});
		}
		expect(bad, `керуючий символ у джерелі:\n${bad.join("\n")}`).toEqual([]);
	});
});
