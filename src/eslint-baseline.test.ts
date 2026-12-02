import { ESLint } from "eslint";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * CODE-QUALITY-v8 § 6.4.2 — базовий набір ESLint увімкнений.
 *
 * Чому цей тест існує. До 2026-08-14 `eslint.config.js` цього проєкту починався
 * блоком із семи `'off'`: `no-explicit-any`, `no-unused-vars`, `ban-ts-comment`,
 * `svelte/no-at-html-tags`, `svelte/require-each-key`,
 * `svelte/prefer-svelte-reactivity`, `svelte/no-navigation-without-resolve`.
 * Тобто рівно те, чим пакет виражає власні CRITICAL і HIGH. `npm run lint` давав
 * нуль попереджень — і цей нуль ішов у звіт про якість нарівні з нулем у
 * проєкті, де ті самі правила увімкнені.
 *
 * Тест читає ЗІБРАНИЙ конфіг (`calculateConfigForFile`), а не текст файлу:
 * правило може зникнути через зміну пресету, і в тексті цього не видно.
 *
 * Правила з боргом (`warn`) навмисно проходять перевірку: борг у звіті — це не
 * те саме, що вимкнене правило. Тест ловить лише `off`.
 */
const BASELINE = [
	"no-restricted-imports",
	"no-eval",
	"no-implied-eval",
	"no-new-func",
	"no-script-url",
	"no-restricted-syntax",
	// DEBUGGING-v8 § 4. Вимкнення поверне стан, у якому налагоджувальний вивід
	// їде в продакшн повз буфер логів і повз звіт для розробника.
	"no-console",
	"no-restricted-globals",
	"no-restricted-properties",
	"@typescript-eslint/no-explicit-any",
	"@typescript-eslint/no-unused-vars",
	"@typescript-eslint/ban-ts-comment",
	"svelte/no-at-html-tags",
	"svelte/require-each-key",
	"svelte/valid-compile",
	"svelte/prefer-svelte-reactivity",
	"svelte/no-navigation-without-resolve",
] as const;

/**
 * Файл-зразок мусить бути `.svelte`: частина правил (`svelte/*`) живе лише в
 * overrides-блоці для цього розширення, і на `.ts` їх у зібраному конфігу немає.
 * Файли зі списку винятків для `svelte/no-at-html-tags` для зразка не годяться.
 */
const SAMPLE = "src/routes/+layout.svelte";

function levelOf(entry: unknown): string | number | undefined {
	return Array.isArray(entry)
		? (entry[0] as string | number)
		: (entry as string | number);
}

/**
 * Один екземпляр на весь файл, а не по одному на `describe`.
 *
 * Дорога тут не сама перевірка, а ПЕРШЕ розвʼязання конфігу: воно вантажить
 * пресети `typescript-eslint` і `eslint-plugin-svelte` цілком. Заміряно в
 * цьому проєкті окремим процесом: `new ESLint()` — 1 мс, перший
 * `calculateConfigForFile` — 13,9 с, другий на тому ж екземплярі — 0 мс, а на
 * СВІЖОМУ екземплярі в тому ж процесі — 9 мс. Тобто платить перший виклик у
 * процесі, і другий `describe` нижче їде вже по теплому кешу модулів.
 *
 * Спільний екземпляр цього не пришвидшує (кеш модулів усе одно процесний), але
 * прибирає друге джерело того самого конфігу: два екземпляри могли б
 * розійтися, якби колись зʼявився конструктор із параметрами.
 */
const eslint = new ESLint();

/**
 * Бюджет часу для обох хуків цього файлу — однаковий і з реальним запасом.
 *
 * Доти в першому хуку стояло 30 с, у другому — 120 с, і це було рівно навпаки
 * до вартості: перший платить за завантаження пресетів, другий їде по теплому
 * кешу. `npm run test:unit` (35 файлів, 8 воркерів) валив саме перший хук
 * `Hook timed out in 30000ms` — і разом із ним у звіт ішли **17 пропущених**
 * перевірок замість зеленого CRITICAL-гейта. Окремо той самий файл проходить
 * за 7 с, тобто гейт червонів від завантаження машини, а не від порушення.
 *
 * Це той самий клас, що й вимкнене правило: плаваючий гейт гірший за
 * відсутній, бо на нього перестають дивитися (AI-AGENT-PITFALLS-v8 § 1).
 *
 * Зворотний експеримент: поставити сюди 100 (мс) — обидва `describe` мусять
 * упасти на хуку, а не «пройти» пропущеними перевірками.
 */
const HOOK_BUDGET_MS = 120_000;

describe("базовий набір ESLint (CODE-QUALITY-v8 § 6.4.1)", () => {
	// Node API замість `npx eslint --print-config`: з Node 22+ спроба запустити
	// `.cmd` без `shell: true` падає з EINVAL, а `shell: true` дає DEP0190.
	// Через API це той самий зібраний конфіг, тільки без підпроцесу й швидше.
	let rules: Record<string, unknown>;

	beforeAll(async () => {
		const config = (await eslint.calculateConfigForFile(SAMPLE)) as {
			rules: Record<string, unknown>;
		};
		rules = config.rules;
	}, HOOK_BUDGET_MS);

	it.each(BASELINE)("%s не вимкнене", (rule) => {
		const level = levelOf(rules[rule]);
		expect(
			level,
			"правило відсутнє у зібраному конфігу — звіт lint не покриває цей клас порушень",
		).toBeDefined();
		expect(
			level,
			"правило вимкнене — зелений lint нічого не доводить",
		).not.toBe("off");
		expect(
			level,
			"правило вимкнене — зелений lint нічого не доводить",
		).not.toBe(0);
	});
});

/**
 * Борг у режимі `warn` — число, яке ЛИШЕ спадає (CODE-QUALITY-v8 § 6.4.3).
 *
 * ## Навіщо ще одна перевірка поруч із попередньою
 *
 * Та вище доводить, що правило не `off`. Вона нічого не каже про КІЛЬКІСТЬ, а
 * саме кількість і є боргом: `warn` лишає порушення у звіті рівно для того, щоб
 * за ним можна було стежити. Без гейта стежити нічим — і це не гіпотеза. У
 * `DigitalWorkshop`, єдиному проєкті, де цей ратчет уже стояв, числа перед тим
 * розійшлися з дійсністю двічі в одному файлі: 17 проти реальних 16 і 66 проти
 * 65. Клас, який AI-AGENT-PITFALLS-v8 § 5.5 називає прямо: «число зі звіту
 * старіє саме тоді, коли робота йде добре».
 *
 * ## Стан на момент увімкнення
 *
 * Дванадцять адрес без `resolve()`. Правило лишається `warn`, бо разова зміна на
 * дванадцять місць непереглядна, — але з цієї хвилини число може лише спадати.
 *
 * Заодно прибрано мертву директиву `eslint-disable-next-line prefer-rest-params`
 * у `services/analytics.ts`: правила в конфігу немає, тож директива нічого не
 * вимикала, а `--report-unused-disable-directives` рахував її окремим
 * попередженням без `ruleId`. Той самий клас, що вимкнення, яке виглядає
 * зробленим і не зроблене.
 *
 * ## Чому саме РІВНІСТЬ, а не «не більше»
 *
 * «Не більше» ловить зростання й пропускає застарівання: виправив три місця —
 * число лишилося старим, і наступний читач бачить борг, якого немає. Рівність
 * змушує опустити число тим самим комітом, яким борг скоротили.
 *
 * ## Чому перебір у тілі `it`, а не `it.each`
 *
 * `it.each` над ПОРОЖНЬОЮ мапою не падає — він створює нуль перевірок і
 * звітує зелено. Тобто в проєкті з нульовим боргом ратчет виглядав би робочим
 * і не перевіряв нічого: рівно та тест-заглушка, яку пакет називає CRITICAL.
 * Перебір у тілі одного `it` дає той самий звіт і не має цього стану.
 */
const DEBT: Readonly<Record<string, number>> = {
	"svelte/no-navigation-without-resolve": 12,
};

describe("борг ESLint — число, що лише спадає (CODE-QUALITY-v8 § 6.4.3)", () => {
	let counts: Record<string, number>;
	let errors = 0;
	let linted = 0;

	beforeAll(async () => {
		// Той самий прохід, що й `npm run lint`, тільки через Node API: запуск
		// `.cmd` без `shell: true` з Node 22+ падає з EINVAL, а `shell: true`
		// дає DEP0190. Запас за таймаутом навмисний — плаваючий гейт гірший за
		// відсутній, бо на нього перестають дивитися.
		const results = await eslint.lintFiles(["."]);
		counts = {};
		linted = results.length;
		for (const result of results) {
			for (const message of result.messages) {
				const rule = message.ruleId ?? "(без правила)";
				counts[rule] = (counts[rule] ?? 0) + 1;
				if (message.severity === 2) errors++;
			}
		}
	}, HOOK_BUDGET_MS);

	it("перевірка жива: lint пройшов по джерелах проєкту", () => {
		/*
		 * Межа не нуль, і це різні твердження.
		 *
		 * `> 0` ловить лише повністю мертвий прохід. Але гейт так само міряє
		 * порожнечу, коли `eslint.config` почав ігнорувати майже все: один
		 * узятий файл дасть нуль попереджень, мапа боргу зійдеться, і це
		 * прочитається як «боргу немає».
		 *
		 * 317 — заміряно прогоном на момент коміту. Межа вдвічі нижча: не
		 * падає на звичайному рості й скороченні дерева, але порожнечу називає.
		 * Взято з `adoptananimal` (`bfaa531`), де цей клас і знайшли.
		 */
		expect(
			linted,
			"ESLint не взяв жодного файлу — гейт міряє порожнечу",
		).toBeGreaterThan(200);
	});

	it("помилок немає — борг це попередження, а не поламана збірка", () => {
		expect(errors, "lint червоний: це вже не борг, а зламаний гейт").toBe(0);
	});

	it("борг не зріс і жодне число не застаріло", () => {
		const drift: string[] = [];
		for (const [rule, declared] of Object.entries(DEBT)) {
			const actual = counts[rule] ?? 0;
			if (actual > declared) {
				drift.push(
					`${rule}: борг ВИРІС — ${actual} проти записаних ${declared}. ` +
						"Правило в режимі warn лише для того, щоб число спадало.",
				);
			} else if (actual < declared) {
				drift.push(
					`${rule}: борг скоротився до ${actual}, а в DEBT досі ${declared}. ` +
						"Опустіть число тим самим комітом — інакше воно застаріє мовчки.",
				);
			}
		}
		expect(drift, drift.join("\n")).toEqual([]);
	});

	it("немає боргу без записаного числа", () => {
		const unlisted = Object.keys(counts).filter((rule) => !(rule in DEBT));
		expect(
			unlisted,
			`правило дає попередження, а числа для нього немає:\n${unlisted.join("\n")}`,
		).toEqual([]);
	});

	it("сума боргу дорівнює тому, що звітує lint", () => {
		const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
		const declared = Object.values(DEBT).reduce((sum, n) => sum + n, 0);
		expect(total, "сума в DEBT розійшлася з прогоном").toBe(declared);
	});
});
